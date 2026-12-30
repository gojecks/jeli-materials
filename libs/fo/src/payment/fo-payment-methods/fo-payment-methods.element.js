import { EventEmitter } from '@jeli/core';
import { FoPaymentMethodsService } from './fo-payment-methods.service';
import { ModalService } from '../../modal/modal.service';

Element({
    selector: 'fo-payment-methods',
    templateUrl: './fo-payment-methods.element.html',
    styleUrl: './fo-payment-methods.element.scss',
    events: [
        'onPaymentValidation:emitter',
        'onPaymentSelected:emitter'
    ],
    viewChild: [
        'stripeMountView:HTMLElement=#stripeMountView',
        'deletePaymentMethod:TemplateRef=#deletePaymentMethodView',
        'addPaymentMethod:TemplateRef=#addPaymentMethodView',
        'editCardDetails:TemplateRef=editCardDetailsView'
    ],
    props: [
        'token',
        'name',
        'canMakePayment',
        'regenerateToken',
        'btnText',
        'merchant',
        'stripeConfig',
        'existingPaymentConfig'
    ],
    DI: [
        'changeDetector?',
        FoPaymentMethodsService,
        ModalService
    ]
})
export class FoPaymentMethodsElement {
    constructor(changeDetector, foPaymentMethodsService, modalService) {
        this.foPaymentMethodsService = foPaymentMethodsService;
        this.changeDetector = changeDetector;
        this.modalService = modalService;
        var curDate = new Date();
        this.canMakePayment = true;
        this.currentYear = curDate.getFullYear();
        this.currentMonth = curDate.getMonth() + 1;
        this.validationInProgress = false;
        this.onPaymentValidation = new EventEmitter();
        this.onPaymentSelected = new EventEmitter();
        this.tokenResponse = null;
        this.regenerateToken = true;
        this.btnText = 'Pay Now';
        this.merchant = 'omise';
        this.selectedMethodType = null;
        this.customerDetails = {};
        this.cardEditor = {};
        this.initializeCounter = 0;
        this._existingPaymentConfig = {
            enabled: false,
            header: 'Payment Methods',
            btnClass: 'btn-outline-primary',
            btnLabel: 'Add Payment Method',
            query: {
                'metadata.userId': null
            },
            onCreate: {},
            paymentMethods: [{
                title: 'Add a credit / debit card',
                description: 'We accept Visa, MasterCard, JCB and American Express',
                type: 'card'
            }],
            modalTitles: {
                deletePaymentMethod: 'Delete Payment Method',
                addPaymentMethod: 'Add Payment Method',
                editCardDetails: 'Edit Details'
            }
        };
        this.stripeConfig = null;
        this.paymentFormData = foPaymentMethodsService.getFormControl();
    }

    get formValid() {
        return (this.isStripePayment ? this.foPaymentMethodsService.stripeFormcomplete() : this.paymentFormData.valid)
    }

    set existingPaymentConfig(value) {
        Object.assign(this._existingPaymentConfig, value || {});
    }

    get existingPaymentConfig() {
        return this._existingPaymentConfig;
    }

    set stripeMountView(element){
        this.foPaymentMethodsService.mountStripeView(element);
    }

    get stripeMountView(){
        return null;
    }

    didInit() {
        this.clearFields();
        this.isStripePayment = (this.merchant == 'stripe');
        if (!this.token) {
            this.foPaymentMethodsService.getToken(this.merchant)
                .then(res => {
                    this.token = res.result.token;
                    // viewDidLoad already triggered before token was loaded;
                    if (this.initializeCounter) this.initializePayment();
                    this.loadPaymentMethods();
                }, () => {
                    this.errMsg = 'Card collection not possible at this time due to missing token.';
                })
        }
    }

    viewDidLoad() {
        this.initializePayment();
    }

    viewDidDestroy(){
        this.foPaymentMethodsService.unMountStripeView();
    }

    getCardType() {
        var card = this.foPaymentMethodsService.getCardType(this.paymentFormData.value.number);
        return card ? card.type : 'N/A';
    }

    hasError(fieldName) {
        var field = this.paymentFormData.getField(fieldName);
        return field.touched && field.invalid;
    }

    clearFields() {
        this.paymentFormData.reset({
            name: this.name
        });
    }

    validateCardDetails() {
        // token already generated no need to generate new
        if (this.tokenResponse && !this.regenerateToken) {
            return this.onPaymentValidation.emit({
                type: this.merchant,
                token: this.tokenResponse
            });
        }

        this.errMsg = "";
        /**
         * Omise config
         */
        this.validationInProgress = true;
        this.foPaymentMethodsService
            .createToken(this.merchant, this.token, this.paymentFormData.value)
            .then(res => {
                this.tokenResponse = res;
                if (this.existingPaymentConfig.enabled){
                    // the loader stays until the card is saved
                    this.addCardToCustomer();
                } else {
                    this.validationInProgress = false;
                    this.onPaymentValidation.emit({
                        type: this.merchant,
                        token: this.tokenResponse
                    });
                }
            }, err => {
                this.validationInProgress = false;
                this.errMsg = err.message;
                this.changeDetector.detectChanges();
            });
    }

    addCardToCustomer() {
        if (!this.customerDetails.cards){
            this.customerDetails.cards = [];
        }
            
        var payload = {
            [this.isStripePayment ? 'payment_method' : 'source']: this.tokenResponse.id,
            metadata: {
                created: +new Date
            }
        };

        if (!this.customerDetails.id && this.existingPaymentConfig.onCreate) {
            Object.assign(payload, this.existingPaymentConfig.onCreate);
        }

        this.onAddError = false;
        this.foPaymentMethodsService.paymentMethods(this.merchant, {
            cid: this.customerDetails.id,
            payload
        }, 'POST').then(res => {
            this.validationInProgress = false;
            const result = res.result || {};
            const added = (result.cards && result.cards.length) ? result.cards : [this.tokenResponse.card];
            if (this.customerDetails.id){
                this.customerDetails.cards.push.apply(this.customerDetails.cards, added);
            } else {
                this.customerDetails = Object.assign({}, result, { cards: added });
            }

            // the card was just added to pay with, so select it
            this.emitSelectedCard(added[0]);
            this.openedModalInstance.close();
            this.changeDetector.detectChanges();
        }, (err) => {
            this.validationInProgress = false;
            this.onAddError = err.message;
            this.changeDetector.detectChanges();
        });
    }

    loadPaymentMethods() {
        if (!this._existingPaymentConfig.enabled) return;
        this.foPaymentMethodsService.searchCustomers(
            this.merchant,
            this._existingPaymentConfig.query
        ).then(res => {
            this.customerDetails = res.result || {};
            // payment method already assigned to customer
            this.emitSelectedCard();
            this.changeDetector.detectChanges();
        });
    }

    paymentMethodAction(id, card) {
        this.selectedCard = card;
        if (id == 'setDefaultCard') {
            this.setDefaultCard(card);
        } else if (id == 'deleteCard') {
            this.modalService.confirm(this.deletePaymentMethod,
                [{
                    label: 'Proceed',
                    class: 'btn btn-danger',
                    dismiss: true,
                    action: () => {
                        this.foPaymentMethodsService.paymentMethods(this.merchant, { 
                            cardId: card.id, 
                            cid: this.customerDetails.id
                        }, 'DELETE')
                            .then(() => {
                                this.customerDetails.cards.splice(this.customerDetails.cards.indexOf(card), 1);
                                this.changeDetector.detectChanges();
                            }, err => this.modalService.alert(err.message));
                    }
                }]);
        } else {
            if (id == 'editCardDetails') this.cardEditor = this.toCardEditor(card);
            this.openedModalInstance = this.modalService.createModal({
                template: this[id],
                title: this.existingPaymentConfig.modalTitles[id],
                modalStyle: 'modal-dialog-centered',
                displayType: 'block'
            });

            this.openedModalInstance.open();
            this.openedModalInstance.onModalClosed.subscribe(() => {
                this.foPaymentMethodsService.unMountStripeView();
            })
        }
    }

    setDefaultCard(card) {
        if (this.settingDefault) return;
        this.settingDefault = true;
        this.foPaymentMethodsService.setDefaultCard(this.merchant, {
            cid: this.customerDetails.id,
            cardId: card.id
        }).then(() => {
            // omise flags the card, stripe tracks it on the customer; keep both in step
            this.customerDetails.cards.forEach(item => item.default = (item === card));
            this.customerDetails.default_source = card.id;
            this.emitSelectedCard(card);
        }, err => this.modalService.alert(err.message || 'Unable to change the default card.'))
            .then(() => {
                this.settingDefault = false;
                this.changeDetector.detectChanges();
            });
    }

    // stripe and omise name the same card fields differently
    toCardEditor(card) {
        const stripe = this.isStripePayment;
        const month = stripe ? card.exp_month : card.expiration_month;
        const year = stripe ? card.exp_year : card.expiration_year;
        return {
            name: card.name || '',
            exp: (year && month) ? `${year}-${String(month).padStart(2, '0')}` : '',
            city: (stripe ? card.address_city : card.city) || '',
            postal_code: (stripe ? card.address_zip : card.postal_code) || ''
        };
    }

    updateCardDetails() {
        const card = this.selectedCard;
        const [year, month] = this.cardEditor.exp.split('-').map(Number);
        const payload = this.isStripePayment
            ? { name: this.cardEditor.name, exp_month: month, exp_year: year, address_city: this.cardEditor.city, address_zip: this.cardEditor.postal_code }
            : { name: this.cardEditor.name, expiration_month: month, expiration_year: year, city: this.cardEditor.city, postal_code: this.cardEditor.postal_code };

        this.foPaymentMethodsService.paymentMethods(this.merchant, {
            cid: this.customerDetails.id,
            cardId: card.id,
            payload
        }, 'PUT').then(() => {
            Object.assign(card, payload);
            this.openedModalInstance.close();
            this.changeDetector.detectChanges();
        }, err => this.modalService.alert(err.message || 'Unable to update card.'));
    }

    emitSelectedCard(card){
        // support for only stripe and omise
        if (this.customerDetails.id && this.customerDetails.cards.length){
            this.onPaymentSelected.emit({
                customerId: this.customerDetails.id,
                card: (card || this.customerDetails.cards.find(c => c.id === this.customerDetails.default_source || c.default))
            });
        }
    }

    initializePayment(){
        this.foPaymentMethodsService.loadPaymentScript(this.merchant, () => {
            if (this.isStripePayment && this.token) {
                this.foPaymentMethodsService.initializeStripeForm(this);
            }
            
            // set the initalizeCounter
            if(!this.token){
                this.initializeCounter++;
                return;
            }
        });
    }
}