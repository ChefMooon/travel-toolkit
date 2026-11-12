import { isRecord } from '@/lib/isRecord';
import { TRIP_DOC_SCHEMA_VERSION } from '@/store/types';
import { isIsoTimestamp } from './dates';
import type { DataIssue } from './issues';
import { legacyTripMeta, newUuid, repairTripMeta } from './meta';

export type TripDocumentMigration =
  | { kind: 'ok'; doc: Record<string, unknown>; changed: boolean; issues: DataIssue[] }
  | { kind: 'unsupported'; schemaVersion: number }
  | { kind: 'invalid' };

export function migrateTripDocument(
  raw: unknown,
  ctx: { peerUuid?: (tripId: string) => string | undefined; fallbackUpdatedAt?: string | null; now: string },
): TripDocumentMigration {
  if (!isRecord(raw)) return { kind: 'invalid' };
  const doc: Record<string, unknown> = { ...raw };
  const issues: DataIssue[] = [];
  let changed = false;
  if ('theme' in doc) { delete doc.theme; changed = true; }
  if (doc.meta === undefined) {
    const uuid = ctx.peerUuid?.(String(doc.tripId)) ?? newUuid();
    doc.meta = legacyTripMeta({ uuid, updatedAt: isIsoTimestamp(ctx.fallbackUpdatedAt) ? ctx.fallbackUpdatedAt : null });
    issues.push({ code: 'meta-created', path: 'meta', action: 'defaulted' });
    changed = true;
  } else {
    if (isRecord(doc.meta) && typeof doc.meta.schemaVersion === 'number' && doc.meta.schemaVersion > TRIP_DOC_SCHEMA_VERSION) {
      return { kind: 'unsupported', schemaVersion: doc.meta.schemaVersion };
    }
    const normalized = repairTripMeta(doc.meta, ctx.now);
    if (JSON.stringify(doc.meta) !== JSON.stringify(normalized.value)) {
      doc.meta = normalized.value;
      changed = true;
    }
    issues.push(...normalized.issues);
  }
  return changed ? { kind: 'ok', doc, changed, issues } : { kind: 'ok', doc: raw, changed: false, issues };
}
