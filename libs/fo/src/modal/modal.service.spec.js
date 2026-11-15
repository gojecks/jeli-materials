// modal.service.js in a sandbox with the @jeli/core pieces it touches stubbed (its imports span several lines)
const { readFileSync } = require('fs');
const { join } = require('path');
const vm = require('vm');

function load() {
    class EventEmitter { emit() {} destroy() {} }
    const sandbox = {
        EventEmitter,
        ProviderToken: class {},
        animate: { fadeOut: (el, ms, done) => done() },
        DOMHelper: { remove() {} },
        Service: () => {},
        renderMarkupElements: () => '',
        modalRegistry: new Map(),
        document: { createElement: () => ({ classList: { add() {}, toggle() {} }, addEventListener() {} }) },
        setTimeout, clearTimeout, setInterval, clearInterval
    };
    vm.createContext(sandbox);
    const source = readFileSync(join(__dirname, 'modal.service.js'), 'utf8')
        .replace(/^import[\s\S]*?from\s+'[^']+';/gm, '')
        .replace(/^export /gm, '');
    vm.runInContext(`${source}\nthis.ModalService = ModalService; this.ModalInstance = ModalInstance;`, sandbox);
    return sandbox;
}

// an opened modal without rendering it: open() needs the component factory
function opened(ModalInstance, id, order, options = {}) {
    const modal = new ModalInstance(Object.assign({ id, backDrop: false }, options));
    modal.isOpened = true;
    modal.openedOrder = order;
    return modal;
}

describe('ModalService.closeTopmost', () => {
    it('closes the most recently opened modal and leaves the one under it', () => {
        const { ModalService, ModalInstance } = load();
        const under = opened(ModalInstance, 'under', 1);
        const top = opened(ModalInstance, 'top', 2);
        expect(ModalService.closeTopmost()).toBe(true);
        expect(top.isOpened).toBe(false);
        expect(under.isOpened).toBe(true);
        expect(ModalService.closeTopmost()).toBe(true);
        expect(under.isOpened).toBe(false);
    });

    it('goes by opening order, not by when the modal was created', () => {
        const { ModalService, ModalInstance } = load();
        const createdFirstOpenedLast = opened(ModalInstance, 'a', 5);
        const createdLast = opened(ModalInstance, 'b', 3);
        ModalService.closeTopmost();
        expect(createdFirstOpenedLast.isOpened).toBe(false);
        expect(createdLast.isOpened).toBe(true);
    });

    it('skips created but unopened modals and says false when nothing is open', () => {
        const { ModalService, ModalInstance } = load();
        new ModalInstance({ id: 'never-opened', backDrop: false });
        expect(ModalService.closeTopmost()).toBe(false);
    });

    it('keeps a modal that must not be dismissed (backDropClose off) open, but still reports it', () => {
        const { ModalService, ModalInstance } = load();
        const required = opened(ModalInstance, 'required', 1, { backDropClose: false });
        expect(ModalService.closeTopmost()).toBe(true);
        expect(required.isOpened).toBe(true);
    });

    it('does not close the same modal twice while it fades out', () => {
        const { ModalInstance } = load();
        const modal = opened(ModalInstance, 'fading', 1);
        let cleanUps = 0;
        modal.cleanUp = () => cleanUps++;
        modal.close();
        modal.close();
        expect(cleanUps).toBe(1);
    });
});
