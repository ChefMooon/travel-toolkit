import { describe, expect, it } from 'vitest';
import { bumpTripMeta, createTripMeta, ensureTripMeta, forkTripMeta, isValidTripMeta, legacyTripMeta, repairTripMeta } from './meta';

const now = '2026-11-11T12:00:00.000Z';
const uuid = '123e4567-e89b-42d3-a456-426614174000';

describe('trip metadata', () => {
  it('createTripMeta has null updatedAt and revision 0', () => {
    const meta = createTripMeta(now);
    expect(meta).toMatchObject({ createdAt: now, updatedAt: null, revision: 0, forkedFrom: null });
    expect(isValidTripMeta(meta)).toBe(true);
  });
  it('legacyTripMeta never uses the current time', () => {
    expect(legacyTripMeta({ uuid, updatedAt: null })).toMatchObject({ createdAt: null, updatedAt: null, revision: 0 });
  });
  it('forkTripMeta sets forkedFrom and a new uuid', () => {
    const fork = forkTripMeta(legacyTripMeta({ uuid, updatedAt: null }), now);
    expect(fork).toMatchObject({ createdAt: now, updatedAt: null, revision: 0, forkedFrom: uuid });
    expect(fork.uuid).not.toBe(uuid);
  });
  it('bumpTripMeta increments revision and sets updatedAt', () => {
    expect(bumpTripMeta({ ...legacyTripMeta({ uuid, updatedAt: null }), revision: 2 }, now)).toMatchObject({ revision: 3, updatedAt: now });
  });
  it('repairTripMeta repairs each invalid field and never invents timestamps', () => {
    const result = repairTripMeta({ uuid: 'bad', createdAt: 'bad', updatedAt: 2, revision: -1, schemaVersion: 0, forkedFrom: 'bad', deletedAt: 'bad' }, now);
    expect(result.value).toMatchObject({ createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null, deletedAt: null });
    expect(result.issues.map((issue) => issue.path)).toEqual(['meta.uuid', 'meta.createdAt', 'meta.updatedAt', 'meta.revision', 'meta.forkedFrom', 'meta.schemaVersion', 'meta.deletedAt']);
  });
  it('ensureTripMeta keeps valid meta and appends meta last', () => {
    const valid = legacyTripMeta({ uuid, updatedAt: null });
    const source = { tripId: 'x', tripName: 'x', globalMarkup: 0, couples: [], nonPayingTravellers: [], costs: [], exchangeRates: [], region: 'North America' as const, targetCurrency: 'CAD', meta: valid };
    expect(ensureTripMeta(source, now)).toBe(source);
    const repaired = ensureTripMeta({ ...source, meta: undefined }, now);
    const keys = Object.keys(repaired);
    expect(keys[keys.length - 1]).toBe('meta');
  });
  it('isValidTripMeta rejects bad uuids revisions and timestamps', () => {
    const good = legacyTripMeta({ uuid, updatedAt: null });
    expect(isValidTripMeta({ ...good, uuid: 'bad' })).toBe(false);
    expect(isValidTripMeta({ ...good, revision: -1 })).toBe(false);
    expect(isValidTripMeta({ ...good, createdAt: 'yesterday' })).toBe(false);
  });
});
