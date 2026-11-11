// plain-CJS package: load the ES module source in a sandbox instead of importing it
const { readFileSync } = require('fs');
const vm = require('vm');

const source = readFileSync(__dirname + '/saved-accounts.service.js', 'utf8')
    .replace(/^import .*$/gm, '')
    .replace('export class', 'class') + '\nthis.FoSavedAccounts = FoSavedAccounts;';

// a durable store standing in for AuthSessionManager
function load(config = {}) {
    const durable = {};
    const authManager = {
        getDurable: name => (name in durable ? JSON.parse(durable[name]) : null),
        setDurable: (name, value) => {
            if (value === null || value === undefined) delete durable[name];
            else durable[name] = JSON.stringify(value);
        }
    };
    const sandbox = { Service: () => {}, AuthSessionManager: null, FO_AUTH_CONFIG: config, Date, Object, Array, JSON };
    vm.runInNewContext(source, sandbox);
    return { accounts: new sandbox.FoSavedAccounts(authManager), durable };
}

const account = id => ({ userId: id, email: `${id}@example.com`, name: id });

describe('FoSavedAccounts', () => {
    it('keeps the most recent first and moves a returning account to the top', () => {
        const { accounts } = load();
        accounts.remember(account('a'));
        accounts.remember(account('b'));
        accounts.remember(account('a'));
        expect(accounts.list().map(saved => saved.userId)).toEqual(['a', 'b']);
    });

    it('keeps at most 3 by default, dropping the least recent', () => {
        const { accounts } = load();
        ['a', 'b', 'c', 'd'].forEach(id => accounts.remember(account(id)));
        expect(accounts.list().map(saved => saved.userId)).toEqual(['d', 'c', 'b']);
    });

    it('follows FO_AUTH_CONFIG.savedAccounts.max', () => {
        const { accounts } = load({ savedAccounts: { max: 1 } });
        accounts.remember(account('a'));
        accounts.remember(account('b'));
        expect(accounts.list().map(saved => saved.userId)).toEqual(['b']);
    });

    it('ignores an account without a userId or email, and stores no tokens it was not given', () => {
        const { accounts } = load();
        accounts.remember({ userId: 'x' });
        accounts.remember({ email: 'x@example.com' });
        expect(accounts.list()).toEqual([]);
    });

    it('forgets an account', () => {
        const { accounts } = load();
        accounts.remember(account('a'));
        accounts.remember(account('b'));
        accounts.forget('a');
        expect(accounts.list().map(saved => saved.userId)).toEqual(['b']);
    });

    it('hands the next account over once', () => {
        const { accounts } = load();
        accounts.setNext('b@example.com');
        expect(accounts.takeNext()).toBe('b@example.com');
        expect(accounts.takeNext()).toBe('');
    });
});
