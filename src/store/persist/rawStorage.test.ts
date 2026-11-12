import { afterEach, describe, expect, it, vi } from 'vitest';
import { rawGet, rawRemove, rawSet } from './rawStorage';

describe('raw storage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rawGet distinguishes absent from read failure', () => {
    expect(rawGet('missing')).toEqual({ ok: true, value: null });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(rawGet('blocked')).toEqual({ ok: false });
  });

  it('rawSet and rawRemove return false when storage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(rawSet('key', 'value')).toBe(false);
    expect(rawRemove('key')).toBe(false);
  });
});
