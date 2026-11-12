import { isRecord } from '@/lib/isRecord';
import type { TripMeta, TripSnapshot } from '@/store/types';
import { TRIP_DOC_SCHEMA_VERSION } from '@/store/types';
import { isIsoTimestamp } from './dates';
import type { DataIssue, Normalized } from './issues';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function newUuid(): string {
  return crypto.randomUUID();
}

export function isValidTripMeta(value: unknown): value is TripMeta {
  if (!isRecord(value)) return false;
  return typeof value.uuid === 'string'
    && UUID_RE.test(value.uuid)
    && (value.createdAt === null || isIsoTimestamp(value.createdAt))
    && (value.updatedAt === null || isIsoTimestamp(value.updatedAt))
    && Number.isInteger(value.revision)
    && (value.revision as number) >= 0
    && Number.isInteger(value.schemaVersion)
    && (value.schemaVersion as number) > 0
    && (value.forkedFrom === null || (typeof value.forkedFrom === 'string' && UUID_RE.test(value.forkedFrom)))
    && (!('deletedAt' in value) || value.deletedAt === null || isIsoTimestamp(value.deletedAt));
}

export function createTripMeta(now: string): TripMeta {
  return { uuid: newUuid(), createdAt: now, updatedAt: null, revision: 0, schemaVersion: TRIP_DOC_SCHEMA_VERSION, forkedFrom: null };
}

export function legacyTripMeta(input: { uuid: string; updatedAt: string | null }): TripMeta {
  return { uuid: input.uuid, createdAt: null, updatedAt: input.updatedAt, revision: 0, schemaVersion: TRIP_DOC_SCHEMA_VERSION, forkedFrom: null };
}

export function forkTripMeta(source: TripMeta, now: string): TripMeta {
  return { uuid: newUuid(), createdAt: now, updatedAt: null, revision: 0, schemaVersion: TRIP_DOC_SCHEMA_VERSION, forkedFrom: source.uuid };
}

export function bumpTripMeta(meta: TripMeta, now: string): TripMeta {
  return { ...meta, revision: meta.revision + 1, updatedAt: now };
}

export function repairTripMeta(raw: unknown, now: string): Normalized<TripMeta> {
  if (!isRecord(raw)) {
    return { value: createTripMeta(now), issues: [{ code: 'meta-repaired', path: 'meta', action: 'repaired' }] };
  }
  const issues: DataIssue[] = [];
  const repair = <K extends keyof TripMeta>(key: K, valid: boolean): void => {
    if (!valid) issues.push({ code: 'meta-repaired', path: `meta.${key}`, action: 'repaired' });
  };
  const uuid = typeof raw.uuid === 'string' && UUID_RE.test(raw.uuid) ? raw.uuid : (repair('uuid', false), newUuid());
  const createdAt = raw.createdAt === null || isIsoTimestamp(raw.createdAt) ? raw.createdAt : (repair('createdAt', false), null);
  const updatedAt = raw.updatedAt === null || isIsoTimestamp(raw.updatedAt) ? raw.updatedAt : (repair('updatedAt', false), null);
  const revision = Number.isInteger(raw.revision) && (raw.revision as number) >= 0 ? raw.revision as number : (repair('revision', false), 0);
  const forkedFrom = raw.forkedFrom === null || (typeof raw.forkedFrom === 'string' && UUID_RE.test(raw.forkedFrom))
    ? raw.forkedFrom : (repair('forkedFrom', false), null);
  const schemaValid = Number.isInteger(raw.schemaVersion) && (raw.schemaVersion as number) > 0;
  const schemaVersion = schemaValid && (raw.schemaVersion as number) >= TRIP_DOC_SCHEMA_VERSION
    ? raw.schemaVersion as number : (repair('schemaVersion', false), TRIP_DOC_SCHEMA_VERSION);
  const deletedAt = raw.deletedAt === undefined ? undefined
    : raw.deletedAt === null || isIsoTimestamp(raw.deletedAt) ? raw.deletedAt
      : (repair('deletedAt', false), null);
  const value: TripMeta = { uuid, createdAt, updatedAt, revision, schemaVersion, forkedFrom, ...(deletedAt === undefined ? {} : { deletedAt }) };
  return { value, issues };
}

export function ensureTripMeta(snapshot: TripSnapshot, now: string): TripSnapshot & { meta: TripMeta } {
  if (isValidTripMeta(snapshot.meta)) return snapshot as TripSnapshot & { meta: TripMeta };
  return { ...snapshot, meta: repairTripMeta(snapshot.meta, now).value };
}

// Defined for a later sync implementation; nothing reads or writes it.
export type Tombstone = { kind: 'trip' | 'slot' | 'zone'; id: string; deletedAt: string };
