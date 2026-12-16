import type { Normalized, DataIssue } from '@/lib/tripDocument/issues';
import type { StoreId } from './keys';

export type SyncScope = 'sync' | 'device-local';
export type StoreScope = SyncScope | Record<string, SyncScope>;

export interface MigrationContext {
  peer(id: StoreId): Record<string, unknown> | null;
  now(): string;
  newUuid(): string;
}

export type MigrationResult<S = Record<string, unknown>> =
  | { kind: 'ok'; state: S; issues: DataIssue[]; quarantine?: { reason: string; raw: unknown }[] }
  | { kind: 'unsupported'; reason: string };

export interface PersistedStoreConfig<S, P extends object> {
  id: StoreId;
  version: number;
  scope: StoreScope;
  partialize(state: S): P;
  validate(persisted: unknown, current: S): Normalized<S>;
  needsMigration?(state: Record<string, unknown>, envelopeVersion: number): boolean;
  migrate?(state: Record<string, unknown>, envelopeVersion: number, ctx: MigrationContext): MigrationResult;
  migrateMissing?(ctx: MigrationContext): P | null;
  onBeforeHydrate?(): void;
  onHydrated?(state: S): void;
  onHydrateSettled?(): void;
}

export type StorageWriteResult = { ok: true; result: 'equal' | 'written' } | { ok: false; reason: 'blocked' | 'io' };

export type CoordinatedFailure = 'blocked' | 'io' | 'conflict' | 'unavailable';
export type CoordinatedResult<T> = { ok: true; value: T } | { ok: false; reason: CoordinatedFailure; fallbackValue?: unknown };
