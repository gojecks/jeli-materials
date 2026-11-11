import { checkConditions } from '../utils';

// Runs a workflow of tasks in the platform's shape: each task has an id, an executor, optional conditions and inputs.
// A task's result is stored under its id and read later as @outputs.<id>. The workflow is data (JSON), never code.
export class WorkflowSteps {
    static get EXECUTORS() { return ['db.read', 'db.crud', 'file.upload']; }
    static get CRUD_OPS() { return ['insertOne', 'updateOne']; }
    static get CONDITION_TYPES() { return ['truthy', 'falsy', 'eq', 'neq', 'gt', 'lt', 'in', 'notin']; }

    // The problems with a workflow, as a list of messages. An empty list means it can run.
    static validate(workflow) {
        if (!workflow || typeof workflow !== 'object') return ['the workflow must be a JSON object'];
        const problems = [];
        if (!Array.isArray(workflow.tasks) || !workflow.tasks.length) problems.push('tasks must be a non-empty list');
        const ids = new Set();
        (workflow.tasks || []).forEach((task) => {
            if (!task || typeof task !== 'object') return problems.push('a task must be an object');
            if (!task.id || ids.has(task.id)) problems.push('every task needs its own id');
            ids.add(task.id);
            if (!WorkflowSteps.EXECUTORS.includes(task.executor)) problems.push(`${task.id}: unknown executor "${task.executor}"`);
            const inputs = task.inputs || {};
            if (task.executor === 'db.read' && (!inputs.table || typeof inputs.where !== 'object')) problems.push(`${task.id}: db.read needs a table and a where object`);
            if (task.executor === 'db.crud') {
                if (!WorkflowSteps.CRUD_OPS.includes(inputs.op)) problems.push(`${task.id}: db.crud op must be insertOne or updateOne`);
                if (!inputs.table || typeof inputs.data !== 'object') problems.push(`${task.id}: db.crud needs a table and data`);
                if (inputs.op === 'updateOne' && !inputs.id) problems.push(`${task.id}: updateOne needs an id`);
            }
            if (task.executor === 'file.upload' && (!inputs.rowId || !inputs.files)) problems.push(`${task.id}: file.upload needs rowId and files`);
            if (task.conditions !== undefined && !Array.isArray(task.conditions)) problems.push(`${task.id}: conditions must be a list of groups`);
            for (const group of Array.isArray(task.conditions) ? task.conditions : []) {
                for (const [path, condition] of Object.entries(group || {})) {
                    if (!path.startsWith('@')) problems.push(`${task.id}: a condition must start with @ (got ${path})`);
                    if (!WorkflowSteps.CONDITION_TYPES.includes(condition?.type ?? condition?.operator)) problems.push(`${task.id}: unknown condition type "${condition?.type ?? condition?.operator}"`);
                }
            }
        });
        if (workflow.resumeAfter && !ids.has(workflow.resumeAfter)) problems.push(`resumeAfter "${workflow.resumeAfter}" is not a task`);
        return problems;
    }

    // @input.<name>, @files, @context.<name> (the run's values) and @outputs.<task>.<path>. "a ?? b" takes the first alternative with a value.
    // A text can also hold "{@...}" placeholders, e.g. "{@outputs.upload.fileUrl}{@outputs.upload.files.0.name}".
    static lookup(reference, scope) {
        const parts = reference.split('.');
        const first = parts.shift();
        const roots = { input: scope.input, files: scope.files, context: scope.context, outputs: scope.outputs };
        return parts.reduce((node, key) => (node == null ? undefined : node[key]), roots[first]);
    }

    // "{@ref}" placeholders inside a longer text are filled in; the text is null when any of them has no value.
    static interpolate(text, scope) {
        let missing = false;
        const out = text.replace(/\{(@[^{}]+)\}/g, (match, reference) => {
            const found = WorkflowSteps.resolve(reference, scope);
            if (found === null || found === undefined) missing = true;
            return found ?? '';
        });
        return missing ? null : out;
    }

    static resolve(value, scope) {
        if (typeof value === 'string' && /\{@[^{}]+\}/.test(value)) return WorkflowSteps.interpolate(value, scope);
        if (typeof value === 'string' && value.startsWith('@')) {
            for (const part of value.split('??').map(item => item.trim())) {
                const found = part.startsWith('@') ? WorkflowSteps.lookup(part.slice(1), scope) : part;
                if (found !== undefined && found !== null) return found;
            }
            return null;
        }
        if (Array.isArray(value)) return value.map(item => WorkflowSteps.resolve(item, scope));
        // plain objects only: file handles and other browser objects pass through untouched
        if (value && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]') {
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, WorkflowSteps.resolve(item, scope)]));
        }
        return value;
    }

    // The platform's condition check: groups are alternatives, the keys inside a group must all hold.
    static holds(conditions, scope) {
        return checkConditions(conditions, key => WorkflowSteps.resolve(key, scope));
    }

    // executors: { read(table, where) -> rows, crud(op, table, data, id) -> id, upload(rowId, files, path) -> response }.
    static async execute(task, inputs, executors) {
        if (task.executor === 'db.read') return executors.read(inputs.table, inputs.where);
        if (task.executor === 'db.crud') return { id: await executors.crud(inputs.op, inputs.table, inputs.data, inputs.id) };
        return executors.upload(inputs.rowId, inputs.files, inputs.path);
    }

    // Runs the tasks in order for one input (an object of values, plus files). options.context: the run's values (for example the
    // author). options.resume: { id } from an earlier run; the tasks up to and including workflow.resumeAfter are skipped, and
    // that task's result is the id, so only what came after it runs again. Resolves to { status, rowId?, error?, log }.
    static async run(workflow, input, executors, options = {}) {
        const outputs = {};
        const log = [];
        // no files is null rather than an empty list, so a condition on @files is false for a record without photos
        const scope = () => ({ input: input || {}, files: options.files?.length ? options.files : null, context: options.context || {}, outputs });
        const resumeId = () => (workflow.resumeAfter ? outputs[workflow.resumeAfter]?.id ?? null : null);
        let tasks = workflow.tasks;
        if (options.resume && workflow.resumeAfter) {
            outputs[workflow.resumeAfter] = { id: options.resume.id };
            tasks = tasks.slice(tasks.findIndex(task => task.id === workflow.resumeAfter) + 1);
        }
        try {
            for (const task of tasks) {
                if (!WorkflowSteps.holds(task.conditions, scope())) {
                    log.push({ task: task.id, ran: false });
                    continue;
                }
                const inputs = WorkflowSteps.resolve(task.inputs || {}, scope());
                outputs[task.id] = await WorkflowSteps.execute(task, inputs, executors);
                log.push({ task: task.id, ran: true });
            }
            return { status: 'sent', rowId: resumeId(), log };
        } catch (e) {
            return { status: 'failed', rowId: resumeId(), error: e.message || String(e), log };
        }
    }
}
