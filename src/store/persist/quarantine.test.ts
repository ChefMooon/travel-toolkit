import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quarantine } from './quarantine';

describe('quarantine', () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => localStorage.clear());

  it('appends entries and dedupes by raw value', () => {
    expect(quarantine('original', 'bad-one', '{broken', '2026-01-01T00:00:00.000Z')).toBe(true);
    expect(quarantine('original', 'bad-two', '{broken', '2026-01-02T00:00:00.000Z')).toBe(true);
    expect(quarantine('original', 'bad-two', { other: true }, '2026-01-03T00:00:00.000Z')).toBe(true);
    expect(JSON.parse(localStorage.getItem('travel-toolkit-quarantine:original')!).entries).toEqual([
      { at: '2026-01-01T00:00:00.000Z', reason: 'bad-one', raw: '{broken' },
      { at: '2026-01-03T00:00:00.000Z', reason: 'bad-two', raw: { other: true } },
    ]);
  });

  it('does not overwrite an unreadable existing record and returns false', () => {
    localStorage.setItem('travel-toolkit-quarantine:original', '{broken');
    expect(quarantine('original', 'bad', 'raw')).toBe(false);
    expect(localStorage.getItem('travel-toolkit-quarantine:original')).toBe('{broken');
  });

  it('returns false when the write fails', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(quarantine('original', 'bad', 'raw')).toBe(false);
  });
});
