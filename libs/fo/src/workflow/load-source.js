// The source of ES modules, run in a sandbox so their classes can be tested from this CommonJS test runner. Import lines are
// dropped; the modules they name are stubbed here, and the sources listed as dependencies are loaded first.
const { readFileSync } = require('fs');
const { join } = require('path');
const vm = require('vm');

module.exports = function loadSource(file, names, dependencies = [], globals = {}) {
    const sandbox = { debounce: fn => fn, MARKDOWN_REGEX: /$^/, renderMarkupElements: () => '', Service: () => {}, ...globals };
    vm.createContext(sandbox);
    const sources = [...dependencies, file].map(name => readFileSync(join(__dirname, name), 'utf8')
        .replace(/^import .*$/gm, '')
        .replace(/^export /gm, ''));
    vm.runInContext(`${sources.join('\n')}\n${names.map(name => `this.${name} = ${name};`).join('\n')}`, sandbox);
    return sandbox;
};
