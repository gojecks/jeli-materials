// plain-CJS package: load the ES module source in a sandbox instead of importing it
const { readFileSync } = require('fs');
const vm = require('vm');

const source = readFileSync(__dirname + '/auth.session.manager.js', 'utf8')
    .replace(/^import .*$/gm, '')
    .replace('export class', 'class') + '\nthis.AuthSessionManager = AuthSessionManager;';

function load(initial = {}) {
    const store = Object.assign({}, initial);
    const sessionStorage = {
        getItem: key => (key in store ? store[key] : null),
        setItem: (key, value) => { store[key] = String(value); },
        removeItem: key => { delete store[key]; }
    };
    const sandbox = {
        window: { sessionStorage, addEventListener: () => {} },
        document: {},
        location: {},
        console: { log: () => {} },
        Service: () => {},
        AUTH_STORAGE_PROVIDER: null,
        testOrParseJson: value => value,
        setCompValue: (key, obj, value) => { obj[key] = value; },
        deepContext: (key, obj) => obj[key],
        JSON, Object, Date
    };
    vm.runInNewContext(source, sandbox);
    return { AuthSessionManager: sandbox.AuthSessionManager, store };
}

const provider = extra => Object.assign({ storage: true, storageType: 0 }, extra);

describe('AuthSessionManager storage key', () => {
    it('saves and restores under auth-reload by default', () => {
        const { AuthSessionManager, store } = load({ 'auth-reload': JSON.stringify({ token: 'builder' }) });
        const manager = new AuthSessionManager(provider());
        expect(manager.getData('token')).toBe('builder');
        expect(store['auth-reload']).toBeUndefined();

        manager.storeData('token', 'next', true);
        manager.saveSessionStack();
        expect(JSON.parse(store['auth-reload']).token).toBe('next');
    });

    it('keeps the restored session stored with autoSave, so a second launch without beforeunload still has it', () => {
        const { AuthSessionManager, store } = load({ 'auth-reload': JSON.stringify({ token: 'kept' }) });
        new AuthSessionManager(provider({ autoSave: true }));
        expect(JSON.parse(store['auth-reload']).token).toBe('kept');

        const relaunched = new (load(store).AuthSessionManager)(provider({ autoSave: true }));
        expect(relaunched.getData('token')).toBe('kept');
    });

    it('uses a configured storageKey and leaves auth-reload alone', () => {
        const builderSession = JSON.stringify({ token: 'builder' });
        const { AuthSessionManager, store } = load({ 'auth-reload': builderSession });
        const manager = new AuthSessionManager(provider({ storageKey: 'auth-reload:preview:shop' }));
        expect(manager.getData('token')).toBeUndefined();

        manager.storeData('token', 'visitor', true);
        manager.saveSessionStack();
        expect(JSON.parse(store['auth-reload:preview:shop']).token).toBe('visitor');
        expect(store['auth-reload']).toBe(builderSession);

        const reloaded = new (load(store).AuthSessionManager)(provider({ storageKey: 'auth-reload:preview:shop' }));
        expect(reloaded.getData('token')).toBe('visitor');
    });
});

describe('AuthSessionManager durable entries', () => {
    it('writes at once under <storageKey>:<name> and survives destroy() and a reload', () => {
        const { AuthSessionManager, store } = load();
        const manager = new AuthSessionManager(provider());
        manager.setDurable('accounts', [{ userId: 'u1' }]);
        expect(JSON.parse(store['auth-reload:accounts'])).toEqual([{ userId: 'u1' }]);

        manager.destroy();
        const reloaded = new (load(store).AuthSessionManager)(provider());
        expect(reloaded.getDurable('accounts')).toEqual([{ userId: 'u1' }]);
    });

    it('removes the entry when set to null', () => {
        const { AuthSessionManager, store } = load();
        const manager = new AuthSessionManager(provider());
        manager.setDurable('next', 'a@b.c');
        manager.setDurable('next', null);
        expect(store['auth-reload:next']).toBeUndefined();
        expect(manager.getDurable('next')).toBeNull();
    });
});
