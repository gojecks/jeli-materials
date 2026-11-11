import { FoPaymentMethodsService } from '../fo-payment-methods/fo-payment-methods.service';

Element({
    selector: 'fo-payment-history',
    templateUrl: './fo-payment-history.element.html',
    styleUrl: './fo-payment-history.element.scss',
    props: [
        'merchant',
        'query',
        'limit',
        'header'
    ],
    DI: [
        'changeDetector?',
        FoPaymentMethodsService
    ]
})
export class FoPaymentHistoryElement {
    // charged in whole units, so no /100 (stripe and omise both use minor units otherwise)
    static get zeroDecimal() {
        return ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
    }

    constructor(changeDetector, foPaymentMethodsService) {
        this.changeDetector = changeDetector;
        this.foPaymentMethodsService = foPaymentMethodsService;
        this.merchant = 'omise';
        this.query = null;
        this.limit = 20;
        this.header = 'Payment history';
        this.charges = [];
        this.customerId = null;
        this.isLoading = false;
        this.loadFailed = false;
        this.hasMore = false;
    }

    didInit() {
        this.load();
    }

    load(more) {
        if (this.isLoading) return;
        this.isLoading = true;
        this.loadFailed = false;
        if (!more) {
            this.charges = [];
            this.hasMore = false;
        }

        this.resolveCustomer()
            .then(cid => {
                // no customer yet means nothing has been charged
                if (!cid && this.query) return null;
                const last = this.charges[this.charges.length - 1];
                const data = { limit: Number(this.limit) || 20 };
                if (cid) data.cid = cid;
                // stripe pages by cursor, omise by offset
                if (last) Object.assign(data, { starting_after: last.id, offset: this.charges.length });
                return this.foPaymentMethodsService.customerCharges(this.merchant, data);
            })
            .then(res => {
                const result = res && res.result;
                const rows = Array.isArray(result) ? result : ((result && result.data) || []);
                this.charges = this.charges.concat(rows.map(row => this.toCharge(row)));
                this.hasMore = (result && typeof result.has_more == 'boolean')
                    ? result.has_more
                    : ((result && result.total) ? this.charges.length < result.total : rows.length >= (Number(this.limit) || 20));
            }, () => this.loadFailed = true)
            .then(() => {
                this.isLoading = false;
                this.changeDetector.detectChanges();
            });
    }

    resolveCustomer() {
        if (this.customerId || !this.query) return Promise.resolve(this.customerId);
        return this.foPaymentMethodsService.searchCustomers(this.merchant, this.query)
            .then(res => (this.customerId = (res.result && res.result.id) || null));
    }

    // stripe and omise name the same charge fields differently
    toCharge(row) {
        const currency = String(row.currency || '').toUpperCase();
        const units = FoPaymentHistoryElement.zeroDecimal.includes(currency) ? 1 : 100;
        const created = row.created_at ? new Date(row.created_at) : new Date((row.created || 0) * 1000);
        const card = (row.payment_method_details && row.payment_method_details.card) || row.card || {};
        const refunded = !!(row.refunded || row.amount_refunded > 0 || row.refunded_amount > 0);
        const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : 'Card';
        return {
            id: row.id,
            amount: this.formatAmount((row.amount || 0) / units, currency),
            description: row.description || 'Payment',
            date: created.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
            card: card.last4 || card.last_digits ? `${brand} •••• ${card.last4 || card.last_digits}` : '',
            status: refunded ? 'refunded' : this.toStatus(row.status),
            receiptUrl: row.receipt_url || null
        };
    }

    toStatus(status) {
        if (['succeeded', 'successful', 'paid'].includes(status)) return 'paid';
        if (['failed', 'reversed', 'expired'].includes(status)) return 'failed';
        return 'pending';
    }

    formatAmount(amount, currency) {
        try {
            return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
        } catch (e) {
            return `${currency} ${amount}`;
        }
    }
}
