const { FieldValues } = require('./load-source')('./field-values.js', ['FieldValues']);

describe('FieldValues.convert', () => {
    it('converts numbers, yes/no, and options matched by label or value', () => {
        expect(FieldValues.convert('3,990,000', { type: 'number' })).toEqual({ value: 3990000 });
        expect(FieldValues.convert('No', { type: 'checkbox' })).toEqual({ value: false });
        const options = [{ label: 'condominium', value: 'condo' }];
        expect(FieldValues.convert('condo', { type: 'select', options })).toEqual({ value: 'condo' });
        expect(FieldValues.convert('CONDOMINIUM', { type: 'select', options })).toEqual({ value: 'condo' });
    });

    it('holds values that do not fit, and skips empty ones', () => {
        expect(FieldValues.convert('abc', { type: 'number' }).held).toBe(true);
        expect(FieldValues.convert('maybe', { type: 'checkbox' }).held).toBe(true);
        expect(FieldValues.convert('castle', { type: 'select', options: [{ label: 'condominium', value: 'condo' }] }).held).toBe(true);
        expect(FieldValues.convert('  ', { type: 'text' })).toEqual({ value: undefined });
    });
});
