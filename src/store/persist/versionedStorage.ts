import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { reportDataIssues } from '@/lib/dataIssues';
import type { DataIssue } from '@/lib/tripDocument/issues';
import { backupOnce } from './backup';
import { quarantine } from './quarantine';
import { rawGet, rawRemove, rawSet } from './rawStorage';
import type { CoordinatedResult, MigrationContext, MigrationResult, PersistedStoreConfig, StorageWriteResult } from './types';
import { storageKey, type StoreId } from './keys';

const effectiveState = new Map<string, Record<string, unknown>>();
const blockedKeys = new Set<string>();
const unreadKeys = new Set<string>();
const suppressedWrites = new Map<string, string>();

/** Per-key coordinator for protected stores, using the existing versioned storage envelope. */
export function createStorageCoordinator<P extends object>(config: PersistedStoreConfig<unknown, P>, name: string) {
  const storage = createVersionedStorage(config);
  let expected: string | null | undefined;
  let needsHydration = true;
  let recoveryConflict = false;
  let queue: Promise<void> = Promise.resolve();

  function locked<T>(action: () => CoordinatedResult<T>): Promise<CoordinatedResult<T>> {
    const operation = queue.then(async (): Promise<CoordinatedResult<T>> => {
      if (typeof navigator === 'undefined' || !navigator.locks?.request) return { ok: false, reason: 'unavailable' };
      try { return await navigator.locks.request(`travel-toolkit:${name}`, { mode: 'exclusive' }, action); }
      catch { return { ok: false, reason: 'unavailable' }; }
    });
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  function hydrate(): CoordinatedResult<StorageValue<P> | null> {
    const before = rawGet(name);
    if (!before.ok) return { ok: false, reason: 'io' };
    // Rehydration is not permission to adopt another tab's intervening write.
    if (expected !== undefined && before.value !== expected) {
      if (before.value !== null) {
        try {
          const parsed: unknown = JSON.parse(before.value);
          if (record(parsed) && typeof parsed.version === 'number' && parsed.version > config.version) {
            if (!quarantine(name, 'envelope-newer', before.value)) issue(config, 'quarantine-failed', 'write-failed');
            blockedKeys.add(name);
            issue(config, 'envelope-newer', 'quarantined');
            return { ok: false, reason: 'blocked' };
          }
        } catch { /* Treat altered malformed bytes as a conflict. */ }
      }
      return { ok: false, reason: 'conflict' };
    }
    const value = storage.getItem(name) as StorageValue<P> | null;
    if (unreadKeys.has(name)) return { ok: false, reason: 'io' };
    if (blockedKeys.has(name)) return { ok: false, reason: 'blocked' };
    const after = rawGet(name);
    if (!after.ok) return { ok: false, reason: 'io' };
    // The synchronous adapter reports migration write failures through issues;
    // the coordinated API must also return them to its caller.
    if (value !== null) {
      let migrationWrite = before.value === null;
      if (before.value !== null) {
        try {
          const parsed: unknown = JSON.parse(before.value);
          if (record(parsed) && record(parsed.state)) {
            const version = typeof parsed.version === 'number' ? parsed.version : 0;
            migrationWrite = version < config.version || (config.migrate !== undefined && config.needsMigration?.(parsed.state, version) === true);
          }
        } catch { /* The adapter handles malformed envelopes. */ }
      }
    if (migrationWrite && after.value !== JSON.stringify(value)) {
      // If the migration write failed and the source bytes are still unchanged,
      // keep the validated migration available in memory. Retain the old bytes
      // as the coordinator baseline so any intervening external write conflicts.
      if (after.value !== before.value) return { ok: false, reason: 'conflict' };
      expected = before.value;
      needsHydration = false;
      return { ok: false, reason: 'io', fallbackValue: value };
    }
    }
    expected = after.value;
    needsHydration = false;
    return { ok: true, value };
  }

  function mutate(value: StorageValue<P> | null, guard?: () => boolean): CoordinatedResult<'equal' | 'written'> {
    if (recoveryConflict) return { ok: false, reason: 'conflict' };
    // A failed read is unknown, not an empty baseline. Recover hydration first,
    // then require the caller to reconsider the newly observed state.
    if (needsHydration || expected === undefined) {
      const recovered = hydrate();
      if (recovered.ok) recoveryConflict = true;
      return recovered.ok ? { ok: false, reason: 'conflict' } : { ok: false, reason: recovered.reason };
    }
    const current = rawGet(name);
    if (!current.ok) return { ok: false, reason: 'io' };
    if (current.value !== null) {
      try {
        const parsed: unknown = JSON.parse(current.value);
        if (record(parsed) && typeof parsed.version === 'number' && parsed.version > config.version) {
          if (!quarantine(name, 'envelope-newer', current.value)) issue(config, 'quarantine-failed', 'write-failed');
          blockedKeys.add(name);
          issue(config, 'envelope-newer', 'quarantined');
          return { ok: false, reason: 'blocked' };
        }
      } catch { /* An altered malformed value is a conflict. */ }
    }
    if (blockedKeys.has(name)) return { ok: false, reason: 'blocked' };
    if (current.value !== expected || (guard && !guard())) return { ok: false, reason: 'conflict' };
    let next: string | null;
    try { next = value === null ? null : JSON.stringify(value); } catch { return { ok: false, reason: 'io' }; }
    if (next === current.value) return { ok: true, value: 'equal' };
    if (!(next === null ? rawRemove(name) : rawSet(name, next))) return { ok: false, reason: 'io' };
    const confirmed = rawGet(name);
    if (!confirmed.ok || confirmed.value !== next) return { ok: false, reason: 'io' };
    expected = next;
    return { ok: true, value: 'written' };
  }

  return {
    hydrate: () => locked(hydrate),
    resetSession() {
      expected = undefined;
      needsHydration = true;
      recoveryConflict = false;
    },
    write: (value: StorageValue<P>, guard?: () => boolean) => {
      // Capture bytes before waiting, so the request cannot follow later mutations.
      let captured: StorageValue<P>;
      try { captured = JSON.parse(JSON.stringify(value)) as StorageValue<P>; }
      catch { return Promise.resolve({ ok: false, reason: 'io' } as const); }
      return locked(() => mutate(captured, guard));
    },
    remove: (guard?: () => boolean) => locked(() => mutate(null, guard)),
  };
}

export function withoutPersistWrite<T>(name: string, value: unknown, action: () => T): T {
  const previous = suppressedWrites.get(name);
  suppressedWrites.set(name, JSON.stringify(value));
  try { return action(); } finally {
    if (previous === undefined) suppressedWrites.delete(name);
    else suppressedWrites.set(name, previous);
  }
}

export function consumeSuppressedPersistWrite(name: string, value: unknown): boolean {
  let serialized: string;
  try { serialized = JSON.stringify(value); } catch { return false; }
  if (suppressedWrites.get(name) !== serialized) return false;
  suppressedWrites.delete(name);
  return true;
}

export function verifyConfirmed<P extends object>(name: string, value: StorageValue<P>): StorageWriteResult {
  if (blockedKeys.has(name) || unreadKeys.has(name)) return { ok: false, reason: 'blocked' };
  try {
    const existing = rawGet(name);
    if (!existing.ok || existing.value !== JSON.stringify(value)) return { ok: false, reason: 'io' };
    return { ok: true, result: 'equal' };
  } catch { return { ok: false, reason: 'io' }; }
}

export function writeConfirmed<P extends object>(name: string, value: StorageValue<P>): StorageWriteResult {
  if (blockedKeys.has(name) || unreadKeys.has(name)) return { ok: false, reason: 'blocked' };
  let serialized: string;
  try { serialized = JSON.stringify(value); } catch { return { ok: false, reason: 'io' }; }
  const existing = rawGet(name);
  if (!existing.ok) return { ok: false, reason: 'io' };
  if (existing.value === serialized) {
    if (record(value.state)) effectiveState.set(name, value.state);
    return { ok: true, result: 'equal' };
  }
  if (!rawSet(name, serialized)) return { ok: false, reason: 'io' };
  if (record(value.state)) effectiveState.set(name, value.state);
  return { ok: true, result: 'written' };
}

function issue(config: PersistedStoreConfig<unknown, object>, code: string, action: DataIssue['action']): void {
  reportDataIssues(`storage:${config.id}`, [{ code, path: '', action }]);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function context(): MigrationContext {
  return { peer: readPeerState, now: () => new Date().toISOString(), newUuid: () => crypto.randomUUID() };
}

export function readPeerState(id: StoreId): Record<string, unknown> | null {
  const storageName = storageKey(id);
  const cached = effectiveState.get(storageName);
  if (cached) return cached;
  const raw = rawGet(storageName);
  if (!raw.ok || raw.value === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw.value);
    return record(parsed) && record(parsed.state) ? parsed.state : null;
  } catch {
    return null;
  }
}

export function resetVersionedStorageSession(): void {
  effectiveState.clear();
  blockedKeys.clear();
  unreadKeys.clear();
}

export function createVersionedStorage<P extends object>(config: PersistedStoreConfig<unknown, P>): PersistStorage<P> {
  return {
    getItem(name): StorageValue<P> | null {
      for (let attempt = 0; attempt <= 2; attempt += 1) {
        const read = rawGet(name);
        if (!read.ok) { unreadKeys.add(name); return null; }
        unreadKeys.delete(name);
        if (read.value === null) {
          const missing = config.migrateMissing?.(context()) ?? null;
          if (missing !== null) {
            const value = { state: missing, version: config.version } as StorageValue<P>;
            if (!rawSet(name, JSON.stringify(value))) issue(config, 'write-failed', 'write-failed');
            else if (record(missing)) effectiveState.set(name, missing);
            return value;
          }
          return null;
        }

        let parsed: unknown;
        try { parsed = JSON.parse(read.value); } catch {
          if (!quarantine(name, 'envelope-unparseable', read.value)) {
            blockedKeys.add(name);
            issue(config, 'quarantine-failed', 'write-failed');
          }
          console.error(`Unable to parse persisted data for ${name}.`);
          issue(config, 'envelope-unparseable', 'quarantined');
          return null;
        }
        if (!record(parsed) || !record(parsed.state)) {
          if (!quarantine(name, 'envelope-unparseable', read.value)) {
            blockedKeys.add(name);
            issue(config, 'quarantine-failed', 'write-failed');
          }
          console.error(`Unable to parse persisted data for ${name}.`);
          issue(config, 'envelope-unparseable', 'quarantined');
          return null;
        }
        const envelopeVersion = typeof parsed.version === 'number' ? parsed.version : 0;
        if (envelopeVersion > config.version) {
          const quarantined = quarantine(name, 'envelope-newer', read.value);
          if (!quarantined) issue(config, 'quarantine-failed', 'write-failed');
          blockedKeys.add(name);
          issue(config, 'envelope-newer', 'quarantined');
          return null;
        }
        const state = parsed.state;
        const stateNeedsMigration = config.needsMigration?.(state, envelopeVersion) === true;
        const versionNeedsMigration = envelopeVersion < config.version;
        if ((!stateNeedsMigration || !config.migrate) && !versionNeedsMigration) {
          effectiveState.set(name, state);
          return parsed as StorageValue<P>;
        }
        if (stateNeedsMigration && !config.migrate && !versionNeedsMigration) {
          effectiveState.set(name, state);
          return parsed as StorageValue<P>;
        }

        const migrated: MigrationResult = config.migrate
          ? config.migrate(state, envelopeVersion, context())
          : { kind: 'ok', state, issues: [{ code: 'migrated', path: '', action: 'repaired' }] };
        if (migrated.kind === 'unsupported') {
          if (!quarantine(name, migrated.reason, read.value)) issue(config, 'quarantine-failed', 'write-failed');
          blockedKeys.add(name);
          return null;
        }
        reportDataIssues(`storage:${config.id}`, migrated.issues);
        const backupOk = backupOnce(name, read.value);
        if (!backupOk) issue(config, 'backup-failed', 'write-failed');
        let quarantineOk = true;
        for (const item of migrated.quarantine ?? []) {
          if (!quarantine(name, item.reason, item.raw)) quarantineOk = false;
        }
        if (!quarantineOk) {
          blockedKeys.add(name);
          issue(config, 'quarantine-failed', 'write-failed');
        }
        const result = { state: migrated.state as P, version: config.version };
        effectiveState.set(name, migrated.state);
        if (!backupOk) blockedKeys.add(name);
        if (!backupOk || !quarantineOk) return result;
        const latest = rawGet(name);
        if (!latest.ok) return result;
        if (latest.value !== read.value) {
          if (attempt < 2) continue;
          issue(config, 'race-retry-exhausted', 'write-failed');
          return result;
        }
        if (!rawSet(name, JSON.stringify(result))) issue(config, 'write-failed', 'write-failed');
        return result;
      }
      return null;
    },
    setItem(name, value) {
      let serialized: string;
      try { serialized = JSON.stringify(value); } catch { return; }
      if (consumeSuppressedPersistWrite(name, value)) return;
      if (blockedKeys.has(name) || unreadKeys.has(name)) {
        issue(config, 'writes-blocked', 'blocked');
        return;
      }
      const existing = rawGet(name);
      if (existing.ok && existing.value === serialized) {
        if (record(value.state)) effectiveState.set(name, value.state);
        return;
      }
      if (!rawSet(name, serialized)) {
        issue(config, 'write-failed', 'write-failed');
        return;
      }
      if (record(value.state)) effectiveState.set(name, value.state);
    },
    removeItem(name) {
      effectiveState.delete(name);
      blockedKeys.delete(name);
      unreadKeys.delete(name);
      rawRemove(name);
    },
  };
}
