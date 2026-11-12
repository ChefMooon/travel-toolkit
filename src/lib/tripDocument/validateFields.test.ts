import { describe, expect, it } from 'vitest';
import { V160_TRIP } from '@/store/persistedFixtures';
import { validateTripFields, normalizeExchangeRates, hasRequiredTripShape } from './validateFields';
import type { TripContent } from './fields';

const fallback = V160_TRIP as TripContent;
describe('validateTripFields', () => {
  it('repairs couples', () => {
    const r = validateTripFields({ couples: [{ id: 'c', name: 1, colorIndex: 22, iconIndex: 0, sortOrder: NaN }] }, fallback);
    expect(r.value.couples).toEqual([{ id: 'c', name: '', colorIndex: 1, iconIndex: 1, sortOrder: 0 }]);
    expect(r.issues).toHaveLength(1);
  });
  it('repairs non-paying travellers', () => {
    const r = validateTripFields({ nonPayingTravellers: [{ id: 'n', label: 1, coupleId: null }] }, fallback);
    expect(r.value.nonPayingTravellers).toEqual([{ id: 'n', label: '', coupleId: '' }]);
  });
  it('repairs costs', () => {
    const r = validateTripFields({ costs: [{ id: 'k', name: 2, currency: '', value: '12', markupOverride: 'x', splitType: 'bad', assignedCoupleIds: [1], sortOrder: Infinity, type: 4 }] }, fallback);
    expect(r.value.costs).toEqual([{ id: 'k', name: '', currency: 'EUR', value: 12, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0 }]);
  });
  it('drops malformed exchange rates and keeps first valid duplicate', () => {
    const r = normalizeExchangeRates([{ currency: 'EUR', rateToUSD: 1 }, { currency: '', rateToUSD: 2 }, { currency: 'EUR', rateToUSD: 3 }]);
    expect(r.value).toEqual([{ currency: 'EUR', rateToUSD: 1 }]);
    expect(r.issues).toHaveLength(2);
  });
  it('coerces isOverridden only when present and not boolean', () => {
    expect(normalizeExchangeRates([{ currency: 'EUR', rateToUSD: 1 }, { currency: 'JPY', rateToUSD: 2, isOverridden: 1 }]).value).toEqual([{ currency: 'EUR', rateToUSD: 1 }, { currency: 'JPY', rateToUSD: 2, isOverridden: false }]);
  });
  it('invalid provenance becomes null and absent provenance stays absent', () => {
    const result = normalizeExchangeRates([
      { currency: 'EUR', rateToUSD: 1, fetchedAt: 'yesterday', asOf: '2026-02-30', source: 'unknown' },
      { currency: 'JPY', rateToUSD: 2 },
    ]);
    expect(result.value).toEqual([
      { currency: 'EUR', rateToUSD: 1, fetchedAt: null, asOf: null, source: null },
      { currency: 'JPY', rateToUSD: 2 },
    ]);
  });
  it('repairs scalars', () => {
    const r = validateTripFields({ tripId: 123, tripName: 2, globalMarkup: Infinity, region: 'bad', targetCurrency: '' }, fallback);
    expect(r.value).toMatchObject({ tripId: '123', tripName: '', globalMarkup: fallback.globalMarkup, region: fallback.region, targetCurrency: fallback.targetCurrency });
  });
  it('wrong-typed container falls back with a field-invalid issue', () => {
    const r = validateTripFields({ couples: 'bad' }, fallback);
    expect(r.value.couples).toBe(fallback.couples);
    expect(r.issues).toContainEqual({ code: 'field-invalid', path: 'couples', action: 'defaulted' });
  });
  it('unknown keys are dropped but meta is kept', () => {
    const r = validateTripFields({ unknown: 1, meta: { x: 1 } }, fallback);
    expect(r.value).toHaveProperty('meta', { x: 1 });
    expect(r.value).not.toHaveProperty('unknown');
  });
  it('does not truncate 101 couples or 1001 costs', () => {
    const couples = Array.from({ length: 101 }, (_, i) => ({ id: `c${i}`, name: '', colorIndex: 1, iconIndex: 1, sortOrder: i }));
    const costs = Array.from({ length: 1001 }, (_, i) => ({ id: `k${i}`, name: '', currency: 'EUR', value: 1, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: i }));
    const r = validateTripFields({ couples, costs }, fallback);
    expect(r.value.couples).toHaveLength(101);
    expect(r.value.costs).toHaveLength(1001);
  });
  it('hasRequiredTripShape accepts V160_TRIP and rejects missing arrays', () => {
    expect(hasRequiredTripShape(V160_TRIP)).toBe(true);
    expect(hasRequiredTripShape({ ...V160_TRIP, costs: undefined })).toBe(false);
  });
});
