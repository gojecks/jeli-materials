// Converts a raw value to a field's declared type. { value } when it fits, else { held, reason }. An empty value is { value: undefined }.
export class FieldValues {
    static norm(text) {
        return String(text ?? '').trim().toLowerCase();
    }

    static convert(raw, field) {
        if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return { value: undefined };
        if (field.type === 'text' || field.type === 'textarea') return { value: String(raw).trim() };
        if (field.type === 'number') {
            const number = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/g, ''));
            return Number.isFinite(number) ? { value: number } : { held: true, reason: 'not a number' };
        }
        if (field.type === 'checkbox') {
            const text = FieldValues.norm(raw);
            if (['true', 'yes', '1', 'y'].includes(text) || raw === true) return { value: true };
            if (['false', 'no', '0', 'n'].includes(text) || raw === false) return { value: false };
            return { held: true, reason: 'not yes or no' };
        }
        if (field.type === 'select') {
            const match = (field.options || []).find(option => FieldValues.norm(option.value) === FieldValues.norm(raw) || FieldValues.norm(option.label) === FieldValues.norm(raw));
            return match ? { value: match.value } : { held: true, reason: 'not one of the listed options' };
        }
        return { held: true, reason: `type ${field.type} is not converted here` };
    }
}
