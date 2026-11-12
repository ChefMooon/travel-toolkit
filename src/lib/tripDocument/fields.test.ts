import { describe, expect, expectTypeOf, it } from 'vitest';
import type { TripSnapshot } from '@/store/types';
import { TRIP_CONTENT_FIELDS, pickTripContent, type TripContent, type TripContentField } from './fields';

describe('trip content fields', () => {
  it('lists the thirteen content fields in persisted order', () => {
    expect(TRIP_CONTENT_FIELDS).toEqual([
      'tripId', 'tripName', 'globalMarkup', 'couples', 'nonPayingTravellers', 'costs', 'stops',
      'extraCurrencies', 'exchangeRates', 'region', 'targetCurrency', 'tripStartDate', 'tripEndDate',
    ]);
  });

  it('pickTripContent copies exactly the thirteen fields in order', () => {
    const source: TripContent = {
      tripId: '123456', tripName: 'Trip', globalMarkup: 0, couples: [], nonPayingTravellers: [], costs: [],
      stops: [], extraCurrencies: [], exchangeRates: [], region: 'North America', targetCurrency: 'CAD',
      tripStartDate: '', tripEndDate: '',
    };
    expect(Object.keys(pickTripContent(source))).toEqual([...TRIP_CONTENT_FIELDS]);
    expect(pickTripContent(source)).toEqual(source);
  });

  it('keeps the snapshot field keys aligned with the content field type', () => {
    expectTypeOf<keyof TripSnapshot>().toEqualTypeOf<TripContentField | 'meta'>();
  });
});
