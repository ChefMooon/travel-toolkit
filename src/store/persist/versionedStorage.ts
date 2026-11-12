import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { reportDataIssues } from '@/lib/dataIssues';
import type { DataIssue } from '@/lib/tripDocument/issues';
import { backupOnce } from './backup';
import { quarantine } from './quarantine';
import { rawGet, rawRemove, rawSet } from './rawStorage';
import type { MigrationContext, MigrationResult, PersistedStoreConfig } from './types';
import { storageKey, type StoreId } from './keys';

const effectiveState = new Map<string, Record<string, unknown>>();
const blockedKeys = new Set<string>();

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
}

export function createVersionedStorage<P extends object>(config: PersistedStoreConfig<unknown, P>): PersistStorage<P> {
  return {
    getItem(name): StorageValue<P> | null {
      for (let attempt = 0; attempt <= 2; attempt += 1) {
        const read = rawGet(name);
        if (!read.ok) return null;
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
      if (blockedKeys.has(name)) {
        issue(config, 'writes-blocked', 'blocked');
        return;
      }
      const serialized = JSON.stringify(value);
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
      rawRemove(name);
    },
  };
}
