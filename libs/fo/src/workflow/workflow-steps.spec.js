const { WorkflowSteps } = require('./load-source')('./workflow-steps.js', ['WorkflowSteps'], ['../utils.js']);

// A small in-memory table, with the three executors a workflow uses.
function memoryExecutors() {
    const tables = { categories: [], topics: [] };
    let next = 1;
    const matches = (row, where) => Object.entries(where).every(([key, value]) => (value === null ? row[key] == null : row[key] === value));
    return {
        tables,
        read: async (table, where) => tables[table].filter(row => matches(row, where)),
        crud: async (op, table, data, id) => {
            if (op === 'insertOne') {
                const row = { id: `${table[0]}${next++}`, ...data };
                tables[table].push(row);
                return row.id;
            }
            const row = tables[table].find(item => item.id === id);
            for (const [key, value] of Object.entries(data)) {
                if (value && typeof value === 'object' && '$push' in value) row[key] = [...(row[key] || []), value.$push];
                else if (value && typeof value === 'object' && '$merge' in value) row[key] = { ...(row[key] || {}), ...value.$merge };
                else row[key] = value;
            }
            return id;
        },
        upload: async (rowId, files, path) => ({ files: files.map(file => file.name), path: path.replace('%id%', rowId) })
    };
}

// Creates a category if the name is not there yet, links a new topic to it, then adds a photo field to the topic.
const WORKFLOW = {
    resumeAfter: 'createTopic',
    tasks: [
        { id: 'findCategory', executor: 'db.read', inputs: { table: 'categories', where: { name: '@input.category' } } },
        {
            id: 'createCategory', executor: 'db.crud',
            conditions: [{ '@input.category': { type: 'truthy', value: true }, '@outputs.findCategory.0.id': { type: 'falsy', value: true } }],
            inputs: { op: 'insertOne', table: 'categories', data: { name: '@input.category', subCategories: [] } }
        },
        {
            id: 'createTopic', executor: 'db.crud',
            inputs: { op: 'insertOne', table: 'topics', data: { subject: '@input.title', catId: '@outputs.findCategory.0.id ?? @outputs.createCategory.id', additionalInfo: { price: '@input.price' }, author: '@context.author' } }
        },
        { id: 'uploadPhotos', executor: 'file.upload', conditions: [{ '@files': { type: 'truthy', value: true } }], inputs: { rowId: '@outputs.createTopic.id', files: '@files', path: '%id%/' } },
        {
            id: 'attachPhotos', executor: 'db.crud',
            conditions: [{ '@files': { type: 'truthy', value: true } }],
            inputs: { op: 'updateOne', table: 'topics', id: '@outputs.createTopic.id', data: { additionalInfo: { $merge: { photos: '@outputs.uploadPhotos' } } } }
        }
    ]
};

const input = { category: 'Central', title: 'Corner unit', price: '1,200' };

describe('WorkflowSteps.validate', () => {
    it('accepts a workflow with known executors and conditions', () => {
        expect(WorkflowSteps.validate(WORKFLOW)).toEqual([]);
    });

    it('reports unknown executors, duplicate ids, bad conditions and a missing resume task', () => {
        const problems = WorkflowSteps.validate({
            resumeAfter: 'nowhere',
            tasks: [
                { id: 'a', executor: 'teleport' },
                { id: 'd', executor: 'db.read', conditions: { '@input.x': { type: 'truthy' } }, inputs: { table: 'topics', where: {} } },
                { id: 'a', executor: 'db.read', inputs: { table: 'categories', where: {} } },
                { id: 'c', executor: 'db.crud', conditions: [{ 'input.x': { type: 'maybe' } }], inputs: { op: 'upsert', table: 'topics', data: {} } }
            ]
        });
        expect(problems).toEqual(expect.arrayContaining([
            'a: unknown executor "teleport"',
            'every task needs its own id',
            'c: db.crud op must be insertOne or updateOne',
            'c: a condition must start with @ (got input.x)',
            'c: unknown condition type "maybe"',
            'd: conditions must be a list of groups',
            'resumeAfter "nowhere" is not a task'
        ]));
    });

    it('rejects a workflow without tasks', () => {
        expect(WorkflowSteps.validate({ tasks: [] })).toEqual(['tasks must be a non-empty list']);
    });
});

describe('WorkflowSteps.run', () => {
    it('creates the missing category, writes the row under it, and attaches the files', async () => {
        const db = memoryExecutors();
        const result = await WorkflowSteps.run(WORKFLOW, input, db, { context: { author: 'u1' }, files: [{ name: 'a.jpg' }] });
        expect(result.status).toBe('sent');
        const category = db.tables.categories.find(row => row.name === 'Central');
        const topic = db.tables.topics[0];
        expect(topic).toMatchObject({ subject: 'Corner unit', catId: category.id, author: 'u1' });
        expect(topic.additionalInfo).toEqual({ price: '1,200', photos: { files: ['a.jpg'], path: `${topic.id}/` } });
        expect(result.rowId).toBe(topic.id);
    });

    it('a second run reuses the category that exists', async () => {
        const db = memoryExecutors();
        await WorkflowSteps.run(WORKFLOW, input, db, { context: { author: 'u1' } });
        await WorkflowSteps.run(WORKFLOW, { ...input, title: 'Second' }, db, { context: { author: 'u1' } });
        expect(db.tables.categories.length).toBe(1);
        expect(db.tables.topics.length).toBe(2);
    });

    it('a task whose conditions fail is skipped and logged', async () => {
        const db = memoryExecutors();
        const result = await WorkflowSteps.run(WORKFLOW, input, db, { context: { author: 'u1' } });
        expect(result.log.find(entry => entry.task === 'uploadPhotos')).toEqual({ task: 'uploadPhotos', ran: false });
    });

    it('a failure keeps the row id, and a resume runs only the tasks after the row', async () => {
        const db = memoryExecutors();
        const failing = { ...db, upload: async () => { throw new Error('upload refused'); } };
        const first = await WorkflowSteps.run(WORKFLOW, input, failing, { context: { author: 'u1' }, files: [{ name: 'a.jpg' }] });
        expect(first.status).toBe('failed');
        expect(first.error).toBe('upload refused');
        expect(first.rowId).toBeTruthy();

        const retry = await WorkflowSteps.run(WORKFLOW, input, db, { context: { author: 'u1' }, files: [{ name: 'a.jpg' }], resume: { id: first.rowId } });
        expect(retry.status).toBe('sent');
        expect(db.tables.topics.length).toBe(1);
        expect(db.tables.topics[0].additionalInfo.photos).toEqual({ files: ['a.jpg'], path: `${first.rowId}/` });
        expect(retry.log.map(entry => entry.task)).toEqual(['uploadPhotos', 'attachPhotos']);
    });

    it('a task that throws fails the record with its error, and the tasks after it do not run', async () => {
        const db = memoryExecutors();
        const broken = { ...db, read: async () => { throw new Error('table is locked'); } };
        const result = await WorkflowSteps.run(WORKFLOW, input, broken, { context: { author: 'u1' } });
        expect(result.status).toBe('failed');
        expect(result.error).toBe('table is locked');
        expect(result.log).toEqual([]);
        expect(db.tables.topics.length).toBe(0);
    });
});

describe('WorkflowSteps expressions', () => {
    it('?? takes the first value that exists', () => {
        const scope = { input: {}, files: [], context: {}, outputs: { b: { id: 'second' } } };
        expect(WorkflowSteps.resolve('@outputs.a.id ?? @outputs.b.id', scope)).toBe('second');
        expect(WorkflowSteps.resolve('@outputs.a.id ?? @outputs.c.id', scope)).toBe(null);
    });

    it('file handles pass through untouched', () => {
        const handle = { kind: 'file', getFile: () => null };
        const scope = { input: {}, files: [{ name: 'a.jpg', handle }], context: {}, outputs: {} };
        expect(WorkflowSteps.resolve('@files', scope)[0].handle).toBe(handle);
    });

    it('fills {@...} placeholders inside a text, and gives null when one has no value', () => {
        const upload = { fileUrl: 'https://cdn/r1/', files: [{ name: 'a.jpg' }, { name: 'b.jpg' }] };
        const scope = { input: {}, files: [], context: {}, outputs: { upload } };
        expect(WorkflowSteps.resolve('{@outputs.upload.fileUrl}{@outputs.upload.files.0.name}', scope)).toBe('https://cdn/r1/a.jpg');
        expect(WorkflowSteps.resolve('{@outputs.none.fileUrl}{@outputs.upload.files.0.name}', scope)).toBe(null);
        expect(WorkflowSteps.resolve({ image: 'cover: {@outputs.upload.files.1.name}' }, scope)).toEqual({ image: 'cover: b.jpg' });
    });
});
