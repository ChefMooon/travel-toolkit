import { describe, expect, it } from 'vitest';
import { isRecord } from './isRecord';

describe('isRecord', () => {
  it('accepts plain objects', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ value: 1 })).toBe(true);
  });

  it('rejects arrays null and primitives', () => {
    for (const value of [[], null, undefined, 'value', 1, true]) {
      expect(isRecord(value)).toBe(false);
    }
  });
});
