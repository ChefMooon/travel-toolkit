import { describe, expect, it } from 'vitest';
import { pickField, readRecord } from './validation';

describe('persistence validation helpers', () => {
  it('readRecord handles record undefined and invalid input', () => {
    expect(readRecord({ a: 1 })).toEqual({ value: { a: 1 }, issues: [] });
    expect(readRecord(undefined)).toEqual({ value: {}, issues: [] });
    expect(readRecord('bad')).toEqual({ value: {}, issues: [{ code: 'state-invalid', path: '', action: 'defaulted' }] });
  });

  it('pickField falls back and reports only present invalid values', () => {
    const issues: ReturnType<typeof readRecord>['issues'] = [];
    const guard = (value: unknown): value is number => typeof value === 'number';
    expect(pickField({}, 'count', guard, 2, issues)).toBe(2);
    expect(pickField({ count: 3 }, 'count', guard, 2, issues)).toBe(3);
    expect(pickField({ count: 'bad' }, 'count', guard, 2, issues)).toBe(2);
    expect(issues).toEqual([{ code: 'field-invalid', path: 'count', action: 'defaulted' }]);
  });
});
