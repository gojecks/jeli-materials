import { AUTH_DATABASE_SERIVCE } from '../fo-auth/tokens';
import { UploadService } from '../file-upload/upload.service';
import { FieldValues } from './field-values';

// The executors a workflow runs: db.read, db.crud (insertOne, updateOne with $push and $merge) and file.upload. They are generic:
// any table, any row. The site's form fields, when given, convert values to the declared types before they are written.
Service({
    DI: [AUTH_DATABASE_SERIVCE, UploadService]
})
export class WorkflowExecutors {
    constructor(databaseService, uploadService) {
        this.databaseService = databaseService;
        this.uploadService = uploadService;
    }

    static checkTable(table) {
        if (!/^[a-z_]+$/.test(table || '')) throw new Error(`"${table}" is not a table name`);
    }

    static matches(row, where) {
        return Object.entries(where).every(([key, value]) => (value === null ? row[key] == null : row[key] === value));
    }

    // $push appends to an array once; $merge adds keys to an object. Both are applied to what the row already holds.
    static applyOperators(data, current) {
        const result = {};
        for (const [key, value] of Object.entries(data)) {
            if (value && typeof value === 'object' && '$push' in value) {
                const list = Array.isArray(current[key]) ? current[key] : [];
                result[key] = list.includes(value.$push) ? list : [...list, value.$push];
            } else if (value && typeof value === 'object' && '$merge' in value) {
                result[key] = { ...(current[key] || {}), ...value.$merge };
            } else {
                result[key] = value;
            }
        }
        return result;
    }

    // Converts the values under additionalInfo to the types of the site's fields. A value that does not fit fails the write.
    static typed(data, fields) {
        if (!data.additionalInfo || !fields) return data;
        const additionalInfo = {};
        for (const [key, value] of Object.entries(data.additionalInfo)) {
            const field = fields[key];
            if (!field || typeof value !== 'string') {
                additionalInfo[key] = value;
                continue;
            }
            const converted = FieldValues.convert(value, field);
            if (converted.held) throw new Error(`${key}: ${converted.reason}`);
            additionalInfo[key] = converted.value;
        }
        return { ...data, additionalInfo };
    }

    // The form fields of a site's topics, from its form views: every field by name, with type and options. Files are left out.
    static formFields(template) {
        const fields = {};
        const views = template.views || {};
        const visit = node => {
            if (Array.isArray(node)) return node.forEach(visit);
            if (!node || typeof node !== 'object') return;
            if (node.name && node.type && node.type !== 'fileUpload') fields[node.name] = { source: node.name, type: node.type, options: node.options || [] };
            Object.values(node).forEach(visit);
        };
        for (const form of views.topicsForm || []) {
            for (const item of form.items || []) {
                if (item.viewId) visit(views[item.viewId]);
            }
        }
        return fields;
    }

    read(table, where) {
        WorkflowExecutors.checkTable(table);
        return this.databaseService.core.jQl(`select -* -${table}`).then(tx => {
            const records = tx.limit(0, 100000);
            return (Array.isArray(records) ? records : []).filter(row => WorkflowExecutors.matches(row, where));
        });
    }

    insert(table, data) {
        return this.databaseService.core.jQl(`insert -[%0%] -${table}`, null, [data]).then(res => res.lastInsertId());
    }

    update(table, id, data) {
        return this.databaseService.core.jQl(`update -${table} -%0% -%1%`, null, [data, { id }]).then(() => id);
    }

    // One file per request, so a record with many or large photos never goes over the server's request size limit. The
    // results are merged into one { files, errors }; any file the server refused fails the task.
    async upload(client, rowId, files, pathTemplate) {
        var merged = null;
        var failed = [];
        for (var file of files) {
            try {
                var res = await this.uploadService.multipartUpload([await file.handle.getFile()], {
                    formData: { path: pathTemplate.replace('%id%', rowId) },
                    url: '/v2/uploads',
                    withClient: client
                });
                var result = (res && res.result) || {};
                merged = merged ? Object.assign(merged, result, { files: (merged.files || []).concat(result.files || []) }) : Object.assign({}, result, { files: (result.files || []).slice() });
                if (result.errors && result.errors.length) failed.push(file.name + ' (' + [].concat(result.errors).join(', ') + ')');
            } catch (e) {
                failed.push(file.name + ' (' + WorkflowExecutors.uploadError(e) + ')');
            }
        }
        if (failed.length) throw new Error('could not upload ' + failed.join('; '));
        if (merged) delete merged.errors;
        return merged;
    }

    static uploadError(e) {
        var status = e && (e.status || e.code);
        if (status === 413) return 'too large for the server';
        return (e && (e.message || e.statusText)) || (status ? 'error ' + status : 'failed');
    }

    // The executors for one run. client: the site's client (organisation and application) for uploads; fields: the site's form fields.
    forSite(client, fields = {}) {
        return {
            read: (table, where) => this.read(table, where),
            crud: async (op, table, data, id) => {
                WorkflowExecutors.checkTable(table);
                if (op === 'insertOne') return this.insert(table, WorkflowExecutors.typed(data, fields));
                const current = (await this.read(table, { id }))[0];
                if (!current) throw new Error(`no ${table} row with id ${id}`);
                return this.update(table, id, WorkflowExecutors.typed(WorkflowExecutors.applyOperators(data, current), fields));
            },
            upload: (rowId, files, path) => this.upload(client, rowId, files, path)
        };
    }
}
