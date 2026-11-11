const { WorkflowExecutors } = require('./load-source')('./workflow-executors.js', ['WorkflowExecutors'], ['./field-values.js'], { AUTH_DATABASE_SERIVCE: {}, UploadService: {} });

const file = (name, size = 10) => ({ name, handle: { getFile: async () => ({ name, size }) } });

// An upload service that answers each request from `reply(names)`: a result, or a thrown error.
function executors(reply) {
    const requests = [];
    const uploadService = {
        multipartUpload: async (list, settings) => {
            const names = list.map(item => item.name);
            requests.push({ names, path: settings.formData.path, client: settings.withClient });
            return { result: reply(names) };
        }
    };
    return { requests, run: new WorkflowExecutors({}, uploadService).forSite({ organisation: 'o', application: 'a' }) };
}

describe('WorkflowExecutors upload', () => {
    it('sends one file per request and merges the uploaded files', async () => {
        const { requests, run } = executors(names => ({ files: names.map(name => ({ name })), path: 'r1/' }));
        const result = await run.upload('r1', [file('a.jpg'), file('b.jpg')], '%id%/');
        expect(requests.map(request => request.names)).toEqual([['a.jpg'], ['b.jpg']]);
        expect(requests[0].path).toBe('r1/');
        expect(requests[0].client).toEqual({ organisation: 'o', application: 'a' });
        expect(result).toEqual({ files: [{ name: 'a.jpg' }, { name: 'b.jpg' }], path: 'r1/' });
    });

    it('keeps going after a refused file, then fails naming it', async () => {
        const { requests, run } = executors(names => {
            if (names[0] === 'big.jpg') throw Object.assign(new Error('Request Entity Too Large'), { status: 413 });
            return { files: names.map(name => ({ name })) };
        });
        await expect(run.upload('r1', [file('a.jpg'), file('big.jpg'), file('c.jpg')], '%id%/'))
            .rejects.toThrow('could not upload big.jpg (too large for the server)');
        expect(requests.length).toBe(3);
    });

    it('fails when the server reports errors for a file', async () => {
        const { run } = executors(names => ({ files: [], errors: ['type not allowed'] }));
        await expect(run.upload('r1', [file('a.exe')], '%id%/')).rejects.toThrow('a.exe (type not allowed)');
    });
});
