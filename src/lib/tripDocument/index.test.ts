import { describe, expect, it } from 'vitest';
import { V160_TRIP } from '@/store/persistedFixtures';
import { normalizeTripDocument } from './index';
import { pickTripContent, type TripContent } from './fields';

const fallback = pickTripContent(V160_TRIP as TripContent);
describe('normalizeTripDocument', () => {
  it('V160_TRIP passes with zero issues and deep-equal content', () => {
    expect(normalizeTripDocument(V160_TRIP, fallback)).toEqual({ value: fallback, issues: [] });
  });
  it('is idempotent', () => {
    const once = normalizeTripDocument(V160_TRIP, fallback);
    expect(normalizeTripDocument(once.value, fallback)).toEqual(once);
  });
  it('a non-record input returns the fallback plus one issue', () => {
    expect(normalizeTripDocument(null, fallback)).toEqual({ value: fallback, issues: [{ code: 'document-invalid', path: '', action: 'defaulted' }] });
  });
  it('a missing stops field becomes empty and never comes from the fallback', () => {
    const { stops: _stops, ...raw } = V160_TRIP;
    void _stops;
    expect(normalizeTripDocument(raw, fallback).value.stops).toEqual([]);
  });
});
