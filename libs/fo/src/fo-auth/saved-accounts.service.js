import { AuthSessionManager } from './auth.session.manager';
import { FO_AUTH_CONFIG } from './tokens';

Service({
    DI: [AuthSessionManager]
})
/**
 * Accounts remembered on this device, most recent first, at most FO_AUTH_CONFIG.savedAccounts.max (3).
 * Only identity is kept, no tokens: apart from the account with the active session, each one signs in
 * with its password. Stored through AuthSessionManager's durable entries, so logout and an app's local
 * data wipe leave them; with the default sessionStorage provider they only last as long as the tab.
 */
export class FoSavedAccounts {
    constructor(authManager) {
        this.authManager = authManager;
    }

    get max() {
        return (FO_AUTH_CONFIG.savedAccounts || {}).max || 3;
    }

    list() {
        const accounts = this.authManager.getDurable('accounts');
        return Array.isArray(accounts) ? accounts : [];
    }

    // account: { userId, email, name?, username?, profileImage? }
    remember(account) {
        if (!account || !account.userId || !account.email) return;
        const accounts = this.list().filter(saved => saved.userId !== account.userId);
        accounts.unshift(Object.assign({}, account, { lastUsedAt: Date.now() }));
        this.authManager.setDurable('accounts', accounts.slice(0, this.max));
    }

    forget(userId) {
        this.authManager.setDurable('accounts', this.list().filter(saved => saved.userId !== userId));
    }

    // the account to open the sign-in form for after an app reloads to switch account
    setNext(email) {
        this.authManager.setDurable('accounts.next', email || null);
    }

    // read once, so a later reload shows the account list again
    takeNext() {
        const email = this.authManager.getDurable('accounts.next');
        this.authManager.setDurable('accounts.next', null);
        return email || '';
    }
}
