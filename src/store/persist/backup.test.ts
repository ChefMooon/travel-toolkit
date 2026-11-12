import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupOnce } from './backup';

describe('backupOnce', () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => localStorage.clear());

  it('writes once and never overwrites', () => {
    expect(backupOnce('original', 'first', '2026-01-01T00:00:00.000Z')).toBe(true);
    expect(localStorage.getItem('travel-toolkit-backup-v1.6:original')).toBe(
      JSON.stringify({ backedUpAt: '2026-01-01T00:00:00.000Z', raw: 'first' }),
    );
    expect(backupOnce('original', 'second')).toBe(true);
    expect(JSON.parse(localStorage.getItem('travel-toolkit-backup-v1.6:original')!).raw).toBe('first');
  });

  it('returns false when the write fails', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(backupOnce('original', 'raw')).toBe(false);
  });
});
