import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataIssueLog, getDataIssueLog } from '@/lib/dataIssues';
import type { PersistedStoreConfig } from './types';
import { createVersionedStorage, readPeerState, resetVersionedStorageSession, withoutPersistWrite, writeConfirmed, verifyConfirmed } from './versionedStorage';

type Data = { count: number; label: string };
const key = 'travel-toolkit-forecast-data';
const baseState: Data = { count: 1, label: 'one' };
function config(overrides: Partial<PersistedStoreConfig<unknown, Data>> = {}): PersistedStoreConfig<unknown, Data> {
  return {
    id: 'forecast', version: 1, scope: 'device-local', partialize: (state) => state as Data,
    validate: (state) => ({ value: state as Data, issues: [] }), ...overrides,
  };
}
const envelope = (state: unknown, version = 1) => JSON.stringify({ state, version });

describe('createVersionedStorage', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); resetVersionedStorageSession(); });
  afterEach(() => { resetVersionedStorageSession(); });

  it('blocks writes after a failed hydration read until a successful rehydration', async () => {
    const original = envelope(baseState);
    localStorage.setItem(key, original);
    const storage = createVersionedStorage(config());
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('unavailable'); });
    expect(await storage.getItem(key)).toBeNull();
    read.mockRestore();
    const next = { state: { count: 2, label: 'next' }, version: 1 };
    expect(writeConfirmed(key, next)).toEqual({ ok: false, reason: 'blocked' });
    storage.setItem(key, next);
    expect(localStorage.getItem(key)).toBe(original);
    expect(await storage.getItem(key)).toEqual({ state: baseState, version: 1 });
    expect(writeConfirmed(key, next)).toEqual({ ok: true, result: 'written' });
  });

  it('confirms equality without a write and refuses unequal or unreadable data', () => {
    const value = { state: baseState, version: 1 };
    localStorage.setItem(key, JSON.stringify(value));
    const set = vi.spyOn(Storage.prototype, 'setItem');
    expect(writeConfirmed(key, value)).toEqual({ ok: true, result: 'equal' });
    expect(verifyConfirmed(key, value)).toEqual({ ok: true, result: 'equal' });
    expect(set).not.toHaveBeenCalled();
    expect(verifyConfirmed(key, { ...value, version: 0 })).toEqual({ ok: false, reason: 'io' });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    expect(writeConfirmed(key, value)).toEqual({ ok: false, reason: 'io' });
  });

  it('refuses confirmed writes after a newer envelope blocks the key', async () => {
    const raw = envelope(baseState, 4);
    localStorage.setItem(key, raw);
    await createVersionedStorage(config()).getItem(key);
    expect(verifyConfirmed(key, { state: baseState, version: 1 })).toEqual({ ok: false, reason: 'blocked' });
    expect(writeConfirmed(key, { state: baseState, version: 1 })).toEqual({ ok: false, reason: 'blocked' });
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it('returns valid current data without writing', async () => {
    const raw = envelope(baseState);
    localStorage.setItem(key, raw);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    expect(await createVersionedStorage(config()).getItem(key)).toEqual({ state: baseState, version: 1 });
    expect(set).not.toHaveBeenCalled();
  });

  it('upgrades old and current v1 envelopes before allowing a confirmed write', async () => {
    for (const version of [0, 1]) {
      localStorage.clear();
      resetVersionedStorageSession();
      localStorage.setItem(key, envelope(baseState, version));
      const storage = createVersionedStorage(config());
      await storage.getItem(key);
      const next = { state: { count: 2, label: 'saved' }, version: 1 };
      expect(writeConfirmed(key, next)).toEqual({ ok: true, result: 'written' });
      expect(localStorage.getItem(key)).toBe(JSON.stringify(next));
    }
  });

  it('migrates once: backup written once, migrated value written once, second read writes nothing', async () => {
    localStorage.setItem(key, envelope(baseState, 0));
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const store = createVersionedStorage(config({ needsMigration: () => false, migrate: (state) => ({ kind: 'ok', state: { ...state, count: 2 }, issues: [] }) }));
    expect((await store.getItem(key))?.state.count).toBe(2);
    expect(set.mock.calls.filter(([name]) => name === key || name === `travel-toolkit-backup-v1.6:${key}`)).toHaveLength(2);
    expect((await store.getItem(key))?.state.count).toBe(2);
    expect(set.mock.calls.filter(([name]) => name === key || name === `travel-toolkit-backup-v1.6:${key}`)).toHaveLength(2);
  });

  it('upgrades an older envelope with an identity migration when no migrate function exists', async () => {
    const oldEnvelope = envelope(baseState, 0);
    localStorage.setItem(key, oldEnvelope);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const store = createVersionedStorage(config());
    expect(await store.getItem(key)).toEqual({ state: baseState, version: 1 });
    expect(JSON.parse(localStorage.getItem(`travel-toolkit-backup-v1.6:${key}`) ?? 'null').raw).toBe(oldEnvelope);
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ state: baseState, version: 1 });
    expect(set.mock.calls.filter(([name]) => name === key || name === `travel-toolkit-backup-v1.6:${key}`)).toHaveLength(2);
    await store.getItem(key);
    expect(set.mock.calls.filter(([name]) => name === key || name === `travel-toolkit-backup-v1.6:${key}`)).toHaveLength(2);
  });

  it('restarts the migration when the raw value changes before the write', async () => {
    localStorage.setItem(key, envelope(baseState, 0));
    const migrate = vi.fn((state: Record<string, unknown>) => {
      if (migrate.mock.calls.length === 1) localStorage.setItem(key, envelope({ count: 5, label: 'changed' }, 0));
      return { kind: 'ok' as const, state: { ...state, count: Number(state.count) + 1 }, issues: [] };
    });
    expect((await createVersionedStorage(config({ migrate })).getItem(key))?.state.count).toBe(6);
    expect(migrate).toHaveBeenCalledTimes(2);
  });

  it('quarantines a newer envelope, blocks writes and leaves the raw value untouched', async () => {
    const raw = envelope(baseState, 4); localStorage.setItem(key, raw);
    const store = createVersionedStorage(config());
    expect(await store.getItem(key)).toBeNull(); await store.setItem(key, { state: baseState, version: 1 });
    expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(`travel-toolkit-quarantine:${key}`)).toContain('envelope-newer');
  });

  it('quarantines an unparseable value, logs console.error and returns null', async () => {
    localStorage.setItem(key, '{broken'); const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await createVersionedStorage(config()).getItem(key)).toBeNull();
    expect(error).toHaveBeenCalled(); expect(localStorage.getItem(`travel-toolkit-quarantine:${key}`)).toContain('{broken');
  });

  it('does not throw when the write-back fails and keeps the old raw value', async () => {
    const raw = envelope(baseState, 0); localStorage.setItem(key, raw);
    const originalSetItem = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new Error('blocked');
      return originalSetItem.call(this, name, value);
    });
    const result = await createVersionedStorage(config({ migrate: (state) => ({ kind: 'ok', state, issues: [] }) })).getItem(key);
    expect(result?.state).toEqual(baseState); expect(localStorage.getItem(key)).toBe(raw); set.mockRestore();
  });

  it('does not rewrite the live key when the backup write fails', async () => {
    clearDataIssueLog();
    const raw = envelope(baseState, 0); localStorage.setItem(key, raw);
    const originalSetItem = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
      if (name.startsWith('travel-toolkit-backup-v1.6:')) throw new Error('blocked');
      return originalSetItem.call(this, name, value);
    });
    const storage = createVersionedStorage(config({ migrate: (state) => ({ kind: 'ok', state, issues: [] }) }));
    await storage.getItem(key);
    await storage.setItem(key, { state: { count: 8, label: 'later write' }, version: 1 });
    expect(localStorage.getItem(key)).toBe(raw);
    expect(getDataIssueLog()).toContainEqual(expect.objectContaining({ code: 'backup-failed', source: 'storage:forecast' }));
    set.mockRestore();
  });

  it('blocks writes for the session when a quarantine write fails', async () => {
    localStorage.setItem(key, envelope(baseState, 0));
    const originalSetItem = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
      if (name === `travel-toolkit-quarantine:${key}`) throw new Error('blocked');
      return originalSetItem.call(this, name, value);
    });
    const store = createVersionedStorage(config({ migrate: (state) => ({ kind: 'ok', state, issues: [], quarantine: [{ reason: 'bad', raw: 3 }] }) }));
    await store.getItem(key); await store.setItem(key, { state: { count: 9, label: 'nine' }, version: 1 });
    expect(localStorage.getItem(key)).toContain('"count":1'); set.mockRestore();
  });

  it('reports unsupported migration quarantine failure and keeps writes blocked', async () => {
    clearDataIssueLog();
    const raw = envelope(baseState, 0);
    localStorage.setItem(key, raw);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const originalSetItem = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
      if (name === `travel-toolkit-quarantine:${key}`) throw new Error('blocked');
      return originalSetItem.call(this, name, value);
    });
    const storage = createVersionedStorage(config({ migrate: () => ({ kind: 'unsupported', reason: 'unsupported-document' }) }));
    expect(await storage.getItem(key)).toBeNull();
    await storage.setItem(key, { state: baseState, version: 1 });
    expect(localStorage.getItem(key)).toBe(raw);
    expect(warn).toHaveBeenCalledWith('[data]', 'storage:forecast', expect.objectContaining({ code: 'quarantine-failed' }));
    set.mockRestore();
  });

  it('skips setItem when the serialized value is identical', async () => {
    const value = { state: baseState, version: 1 }; localStorage.setItem(key, JSON.stringify(value));
    const set = vi.spyOn(Storage.prototype, 'setItem'); await createVersionedStorage(config()).setItem(key, value);
    expect(set).not.toHaveBeenCalled();
  });

  it('suppresses only the confirmed write so a subscriber revert is persisted', async () => {
    const storage = createVersionedStorage(config());
    const confirmed = { state: baseState, version: 1 };
    const changed = { state: { count: 2, label: 'changed' }, version: 1 };
    localStorage.setItem(key, JSON.stringify(confirmed));
    const set = vi.spyOn(Storage.prototype, 'setItem');
    withoutPersistWrite(key, confirmed, () => {
      storage.setItem(key, confirmed);
      storage.setItem(key, changed);
      storage.setItem(key, confirmed);
    });
    expect(localStorage.getItem(key)).toBe(JSON.stringify(confirmed));
    expect(set.mock.calls.filter(([name]) => name === key)).toHaveLength(2);
  });

  it('restores outer suppression after a nested call on the same key', async () => {
    const storage = createVersionedStorage(config());
    const outer = { state: baseState, version: 1 };
    const nested = { state: { count: 2, label: 'nested' }, version: 1 };
    localStorage.setItem(key, JSON.stringify(outer));
    const set = vi.spyOn(Storage.prototype, 'setItem');
    withoutPersistWrite(key, outer, () => {
      withoutPersistWrite(key, nested, () => storage.setItem(key, nested));
      storage.setItem(key, outer);
    });
    expect(localStorage.getItem(key)).toBe(JSON.stringify(outer));
    expect(set.mock.calls.filter(([name]) => name === key)).toHaveLength(0);
  });

  it('clearStorage removes the key and lifts the block', async () => {
    localStorage.setItem(key, envelope(baseState, 2)); const storage = createVersionedStorage(config());
    await storage.getItem(key); await storage.removeItem(key); await storage.setItem(key, { state: baseState, version: 1 });
    expect(JSON.parse(localStorage.getItem(key) ?? 'null').state).toEqual(baseState);
  });

  it('migrateMissing result is written when non-null', async () => {
    const storage = createVersionedStorage(config({ migrateMissing: () => baseState }));
    expect((await storage.getItem(key))?.state).toEqual(baseState); expect(localStorage.getItem(key)).toBe(envelope(baseState));
  });

  it('readPeerState reads the session cache first then the raw value', async () => {
    localStorage.setItem(key, envelope(baseState));
    expect(readPeerState('forecast')).toEqual(baseState);
    const storage = createVersionedStorage(config()); await storage.getItem(key);
    expect(readPeerState('forecast')).toEqual(baseState);
  });
});
