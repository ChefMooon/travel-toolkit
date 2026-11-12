import { describe, expect, it } from 'vitest';
import { migrateTripDocument } from './migrate';

const now = '2026-11-11T12:00:00.000Z';
const uuid = '123e4567-e89b-42d3-a456-426614174000';
const legacy = { tripId: '123456', tripName: 'Test', theme: 'dark' };

describe('migrateTripDocument', () => {
  it('adds legacy meta and strips theme', () => {
    const result = migrateTripDocument(legacy, { now });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.doc).not.toHaveProperty('theme');
    expect(result.doc.meta).toMatchObject({ createdAt: null, updatedAt: null, revision: 0 });
  });
  it('is idempotent: a second call returns changed false and the same uuid', () => {
    const first = migrateTripDocument(legacy, { now });
    if (first.kind !== 'ok') throw new Error('unexpected migration result');
    const second = migrateTripDocument(first.doc, { now });
    expect(second).toMatchObject({ kind: 'ok', changed: false, doc: first.doc });
    if (second.kind === 'ok') expect(second.doc.meta).toEqual(first.doc.meta);
  });
  it('adopts the peer uuid', () => {
    const result = migrateTripDocument(legacy, { now, peerUuid: () => uuid });
    expect(result.kind === 'ok' && result.doc.meta).toMatchObject({ uuid });
  });
  it('returns unsupported for a newer document schema', () => {
    expect(migrateTripDocument({ ...legacy, meta: { schemaVersion: 3 } }, { now })).toEqual({ kind: 'unsupported', schemaVersion: 3 });
  });
  it('legacy backfill never uses now for timestamps', () => {
    const result = migrateTripDocument(legacy, { now });
    if (result.kind === 'ok') expect(result.doc.meta).toMatchObject({ createdAt: null, updatedAt: null });
  });
  it('uses a valid fallbackUpdatedAt and ignores an invalid one', () => {
    const valid = migrateTripDocument(legacy, { now, fallbackUpdatedAt: now });
    const invalid = migrateTripDocument(legacy, { now, fallbackUpdatedAt: 'bad' });
    if (valid.kind === 'ok') expect(valid.doc.meta).toMatchObject({ updatedAt: now });
    if (invalid.kind === 'ok') expect(invalid.doc.meta).toMatchObject({ updatedAt: null });
  });
  it('returns invalid for a non-record', () => {
    expect(migrateTripDocument(null, { now })).toEqual({ kind: 'invalid' });
  });
});
