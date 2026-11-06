import { describe, expect, it } from 'vitest';
import {
  getEffectiveCostDate,
  getRouteWarnings,
  normalizeCostLinks,
  normalizeStops,
  resolveCostLocation,
} from './tripRoute';
import { MAX_STOPS, MAX_STOP_CODE_LENGTH, MAX_STOP_LABEL_LENGTH, type CostEntry, type Stop } from './types';

const cost = (extra: Record<string, unknown> = {}): CostEntry =>
  ({
    id: 'c1',
    name: 'Cost',
    currency: 'USD',
    value: 1,
    markupOverride: null,
    splitType: 'shared',
    assignedCoupleIds: [],
    sortOrder: 0,
    ...extra,
  }) as CostEntry;

const stops: Stop[] = [
  { id: 'a', label: 'Paris', arriveDate: '2026-05-01', departDate: '2026-05-04' },
  { id: 'b', label: 'Rome', arriveDate: '2026-05-04', departDate: '2026-05-08' },
  { id: 'c', label: 'Nice' },
];

describe('normalizeStops', () => {
  it('returns [] for non-arrays', () => {
    for (const raw of [undefined, null, 'x', 5, {}, { length: 1 }]) expect(normalizeStops(raw)).toEqual([]);
  });

  it('drops malformed entries and empty labels', () => {
    const result = normalizeStops([null, 'x', 1, [], { id: 1, label: 'A' }, { id: 'a' }, { id: 'b', label: '   ' }, { id: '', label: 'E' }, { id: 'ok', label: 'Ok' }]);
    expect(result).toEqual([{ id: 'ok', label: 'Ok' }]);
  });

  it('dedupes ids keeping the first', () => {
    expect(normalizeStops([{ id: 'a', label: 'One' }, { id: 'a', label: 'Two' }])).toEqual([{ id: 'a', label: 'One' }]);
  });

  it('trims and clamps text and omits empty codes', () => {
    const [stop, noCode] = normalizeStops([
      { id: 'a', label: `  ${'x'.repeat(100)}  `, code: ` ${'ABCDEFG'} ` },
      { id: 'b', label: 'B', code: '   ' },
    ]);
    expect(stop!.label).toHaveLength(MAX_STOP_LABEL_LENGTH);
    expect(stop!.code).toBe('ABCDEFG'.slice(0, MAX_STOP_CODE_LENGTH));
    expect(noCode).toEqual({ id: 'b', label: 'B' });
    expect('code' in noCode!).toBe(false);
  });

  it('drops invalid dates and keeps valid ones', () => {
    expect(normalizeStops([{ id: 'a', label: 'A', arriveDate: '2026-02-30', departDate: '2026-03-01' }])).toEqual([
      { id: 'a', label: 'A', departDate: '2026-03-01' },
    ]);
    expect(normalizeStops([{ id: 'a', label: 'A', arriveDate: null, departDate: 5 }])).toEqual([{ id: 'a', label: 'A' }]);
  });

  it('truncates to MAX_STOPS', () => {
    const raw = Array.from({ length: MAX_STOPS + 5 }, (_, i) => ({ id: `s${i}`, label: `S${i}` }));
    expect(normalizeStops(raw)).toHaveLength(MAX_STOPS);
  });

  it('rebuilds objects in fixed key order and strips extra keys', () => {
    const [stop] = normalizeStops([{ extra: 1, departDate: '2026-01-02', arriveDate: '2026-01-01', code: 'P', label: 'A', id: 'a' }]);
    expect(Object.keys(stop!)).toEqual(['id', 'label', 'code', 'arriveDate', 'departDate']);
  });
});

describe('normalizeCostLinks', () => {
  it('keeps the same reference when nothing changes', () => {
    const costs = [cost(), cost({ id: 'c2', location: { kind: 'stop', stopId: 'a' }, date: '2026-05-02' }), cost({ id: 'c3', location: { kind: 'trip' } })];
    expect(normalizeCostLinks(costs, stops)).toBe(costs);
  });

  it('removes null, malformed and dangling locations', () => {
    const costs = [
      cost({ id: '1', location: null }),
      cost({ id: '2', location: { kind: 'planet' } }),
      cost({ id: '3', location: { kind: 'stop', stopId: 'zzz' } }),
      cost({ id: '4', location: { kind: 'leg', fromStopId: 'a', toStopId: 'zzz' } }),
      cost({ id: '5', location: { kind: 'leg', fromStopId: 'a', toStopId: 'a' } }),
      cost({ id: '6', location: 'a' }),
      cost({ id: '7', location: { kind: 'stop' } }),
    ];
    const result = normalizeCostLinks(costs, stops);
    expect(result).not.toBe(costs);
    for (const c of result) expect('location' in c).toBe(false);
  });

  it('removes invalid or null dates but keeps valid ones', () => {
    const result = normalizeCostLinks([cost({ id: '1', date: null }), cost({ id: '2', date: '2026-13-01' }), cost({ id: '3', date: '2026-05-02' })], stops);
    expect('date' in result[0]!).toBe(false);
    expect('date' in result[1]!).toBe(false);
    expect(result[2]!.date).toBe('2026-05-02');
  });

  it('keeps unchanged cost objects by reference when others change', () => {
    const good = cost({ id: 'g', location: { kind: 'trip' } });
    const result = normalizeCostLinks([good, cost({ id: 'b', location: null })], stops);
    expect(result[0]).toBe(good);
  });

  it('accepts a leg between any two distinct stops, in either direction', () => {
    const costs = [cost({ location: { kind: 'leg', fromStopId: 'c', toStopId: 'a' } })];
    expect(normalizeCostLinks(costs, stops)).toBe(costs);
  });
});

describe('resolveCostLocation', () => {
  it('resolves trip, stop and leg', () => {
    expect(resolveCostLocation(cost({ location: { kind: 'trip' } }), stops)).toEqual({ kind: 'trip' });
    expect(resolveCostLocation(cost({ location: { kind: 'stop', stopId: 'b' } }), stops)).toEqual({ kind: 'stop', stop: stops[1] });
    expect(resolveCostLocation(cost({ location: { kind: 'leg', fromStopId: 'a', toStopId: 'c' } }), stops)).toEqual({ kind: 'leg', from: stops[0], to: stops[2] });
  });

  it('resolves absent, null, malformed and dangling references to unassigned', () => {
    for (const location of [undefined, null, 'x', { kind: 'stop', stopId: 'zzz' }, { kind: 'leg', fromStopId: 'a', toStopId: 'zzz' }, { kind: 'leg', fromStopId: 'a', toStopId: 'a' }, { kind: 'x' }]) {
      expect(resolveCostLocation(cost({ location }), stops)).toEqual({ kind: 'unassigned' });
    }
  });
});

describe('getEffectiveCostDate', () => {
  it('prefers the override', () => {
    expect(getEffectiveCostDate(cost({ date: '2026-06-01', location: { kind: 'stop', stopId: 'a' } }), stops)).toEqual({ start: '2026-06-01', end: '2026-06-01' });
  });

  it('uses the stop arrive to depart range, or the single date it has', () => {
    expect(getEffectiveCostDate(cost({ location: { kind: 'stop', stopId: 'a' } }), stops)).toEqual({ start: '2026-05-01', end: '2026-05-04' });
    const half: Stop[] = [{ id: 'h', label: 'H', departDate: '2026-07-01' }];
    expect(getEffectiveCostDate(cost({ location: { kind: 'stop', stopId: 'h' } }), half)).toEqual({ start: '2026-07-01', end: '2026-07-01' });
    expect(getEffectiveCostDate(cost({ location: { kind: 'stop', stopId: 'c' } }), stops)).toBeNull();
  });

  it('uses the from-stop depart date for a leg', () => {
    expect(getEffectiveCostDate(cost({ location: { kind: 'leg', fromStopId: 'a', toStopId: 'b' } }), stops)).toEqual({ start: '2026-05-04', end: '2026-05-04' });
    expect(getEffectiveCostDate(cost({ location: { kind: 'leg', fromStopId: 'c', toStopId: 'b' } }), stops)).toBeNull();
  });

  it('has no date for the whole trip, unassigned, or dangling references', () => {
    expect(getEffectiveCostDate(cost({ location: { kind: 'trip' } }), stops)).toBeNull();
    expect(getEffectiveCostDate(cost(), stops)).toBeNull();
    expect(getEffectiveCostDate(cost({ location: { kind: 'stop', stopId: 'zzz' } }), stops)).toBeNull();
  });

  it('ignores an invalid override', () => {
    expect(getEffectiveCostDate(cost({ date: 'nope' }), stops)).toBeNull();
  });
});

describe('getRouteWarnings', () => {
  it('has no warnings for a tidy route', () => {
    expect(getRouteWarnings(stops.slice(0, 2), '2026-05-01', '2026-05-08')).toEqual([]);
  });

  it('flags stops outside the trip dates only when a range exists', () => {
    expect(getRouteWarnings(stops.slice(0, 1), '2026-05-02', '2026-05-10')).toEqual([{ type: 'outside-trip-dates', stopId: 'a' }]);
    expect(getRouteWarnings(stops.slice(0, 1), '', '')).toEqual([]);
    expect(getRouteWarnings(stops.slice(0, 1))).toEqual([]);
  });

  it('flags arrive after depart', () => {
    expect(getRouteWarnings([{ id: 'x', label: 'X', arriveDate: '2026-05-05', departDate: '2026-05-03' }])).toEqual([{ type: 'arrive-after-depart', stopId: 'x' }]);
  });

  it('flags overlaps and gaps between consecutive stops', () => {
    const overlap: Stop[] = [
      { id: 'a', label: 'A', arriveDate: '2026-05-01', departDate: '2026-05-05' },
      { id: 'b', label: 'B', arriveDate: '2026-05-03', departDate: '2026-05-06' },
    ];
    expect(getRouteWarnings(overlap)).toEqual([{ type: 'overlap', fromStopId: 'a', toStopId: 'b' }]);
    const gap: Stop[] = [
      { id: 'a', label: 'A', arriveDate: '2026-05-01', departDate: '2026-05-02' },
      { id: 'b', label: 'B', arriveDate: '2026-05-05', departDate: '2026-05-06' },
    ];
    expect(getRouteWarnings(gap)).toEqual([{ type: 'gap', fromStopId: 'a', toStopId: 'b' }]);
  });

  it('does not treat an overnight hop as a gap', () => {
    expect(getRouteWarnings([
      { id: 'a', label: 'A', arriveDate: '2026-05-01', departDate: '2026-05-02' },
      { id: 'b', label: 'B', arriveDate: '2026-05-03' },
    ])).toEqual([]);
  });

  it('skips comparisons when dates are missing', () => {
    expect(getRouteWarnings([{ id: 'a', label: 'A' }, { id: 'b', label: 'B', arriveDate: '2026-05-03' }])).toEqual([]);
  });
});
