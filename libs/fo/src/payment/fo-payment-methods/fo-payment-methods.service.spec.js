// fo-payment-methods.service.js in a sandbox with its imports stubbed
const { readFileSync } = require('fs');
const { join } = require('path');
const vm = require('vm');

function load() {
    const sandbox = { Service: () => {}, LazyLoader: {}, FormControlService: class {}, AUTH_DATABASE_SERIVCE: {} };
    vm.createContext(sandbox);
    const source = readFileSync(join(__dirname, 'fo-payment-methods.service.js'), 'utf8')
        .replace(/^import[\s\S]*?from\s+'[^']+';/gm, '')
        .replace(/^export /gm, '');
    vm.runInContext(`${source}\nthis.FoPaymentMethodsService = FoPaymentMethodsService;`, sandbox);
    return sandbox.FoPaymentMethodsService;
}

describe('FoPaymentMethodsService stripe cards', () => {
    const card = {};
    const withStripe = (stripe) => {
        const service = new (load())({});
        service.stripeCache = { stripe, card };
        return service;
    };

    it('creates a payment method from the card element, not a token', async () => {
        const calls = [];
        const service = withStripe({
            createToken: () => { throw new Error('legacy token'); },
            createPaymentMethod: (data) => { calls.push(data); return Promise.resolve({ paymentMethod: { id: 'pm_1' } }); }
        });
        const result = await service.createToken('stripe', 'pk', { name: 'A' });
        expect(result.id).toBe('pm_1');
        expect(calls[0].type).toBe('card');
        expect(calls[0].card).toBe(card);
        expect(calls[0].billing_details.name).toBe('A');
    });

    it('rejects with the stripe error', async () => {
        const service = withStripe({ createPaymentMethod: () => Promise.resolve({ error: { message: 'Your card number is incomplete.' } }) });
        await expect(service.createToken('stripe', 'pk', { name: 'A' })).rejects.toEqual({ message: 'Your card number is incomplete.' });
    });

    describe('completePayment', () => {
        const confirmed = [];
        const withConfirm = (stripe, reply = Promise.resolve({ result: { paymentProcessed: true } })) => {
            const service = withStripe(stripe);
            service.databaseService = { core: { api: (req) => { confirmed.push(req); return reply; } } };
            return service;
        };
        const needsAction = { result: { requiresAction: true, clientSecret: 'pi_1_secret', paymentIntentId: 'pi_1' } };
        beforeEach(() => confirmed.length = 0);

        it('passes through a payment that needed nothing', async () => {
            const done = { result: { paymentProcessed: true } };
            const service = withConfirm({ handleNextAction: () => { throw new Error('not needed'); } });
            expect(await service.completePayment('stripe', done)).toBe(done);
            expect(await service.completePayment('omise', needsAction)).toBe(needsAction);
            expect(confirmed).toEqual([]);
        });

        it('runs 3-D Secure, then confirms on the server', async () => {
            const secrets = [];
            const service = withConfirm({ handleNextAction: (o) => { secrets.push(o.clientSecret); return Promise.resolve({ paymentIntent: {} }); } });
            const res = await service.completePayment('stripe', needsAction);
            expect(res.result.paymentProcessed).toBe(true);
            expect(secrets).toEqual(['pi_1_secret']);
            expect(confirmed[0]).toEqual({ path: '/v2/payment/stripe/charge/confirm', method: 'POST', data: { paymentIntentId: 'pi_1' } });
        });

        it('still tells the server when authentication fails, and rejects with the stripe error', async () => {
            const service = withConfirm({ handleNextAction: () => Promise.resolve({ error: { message: 'Authentication failed.' } }) }, Promise.reject({ message: 'server 403' }));
            await expect(service.completePayment('stripe', needsAction)).rejects.toEqual({ message: 'Authentication failed.' });
            expect(confirmed.length).toBe(1);
        });
    });
});
