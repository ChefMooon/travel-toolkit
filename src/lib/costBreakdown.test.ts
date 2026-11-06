import { describe, expect, it } from 'vitest';
import { buildCostBreakdown, getTripTotal, buildSummary } from '@/lib/calculations';
import type { CostEntry, Couple, ExchangeRate, Stop } from '@/store/types';

const couples: Couple[] = [
  { id: 'c1', name: 'One', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
  { id: 'c2', name: 'Two', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
  { id: 'c3', name: 'Three', colorIndex: 3, iconIndex: 3, sortOrder: 2 },
];
const stops: Stop[] = [
  { id: 's1', label: 'Paris' },
  { id: 's2', label: 'Rome' },
  { id: 's3', label: 'Paris' },
];
const rates: ExchangeRate[] = [
  { currency: 'USD', rateToUSD: 1 },
  { currency: 'EUR', rateToUSD: 1.0837 },
  { currency: 'JPY', rateToUSD: 0.0067 },
];

let n = 0;
function cost(o: Partial<CostEntry> = {}): CostEntry {
  n++;
  return {
    id: `k${n}`, name: 'x', currency: 'USD', value: 100, markupOverride: null,
    splitType: 'shared', assignedCoupleIds: [], sortOrder: n, ...o,
  };
}
const cents = (v: number | null) => Math.round((v ?? NaN) * 100);
const sumCents = (rows: { amount: number | null }[]) => rows.reduce((s, r) => s + cents(r.amount), 0);

function run(costs: CostEntry[], opts: { c?: Couple[]; r?: ExchangeRate[]; target?: string; markup?: number } = {}) {
  return buildCostBreakdown({
    couples: opts.c ?? couples, costs, stops, globalMarkup: opts.markup ?? 0,
    exchangeRates: opts.r ?? rates, targetCurrency: opts.target ?? 'USD',
  });
}

function keys(o: unknown, out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((v) => keys(v, out));
  else if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) { out.push(k); keys(v, out); }
  }
  return out;
}

describe('buildCostBreakdown', () => {
  it('reconciles multi-currency, markup and residual rounding for both views', () => {
    const costs = [
      cost({ currency: 'EUR', value: 33.33, location: { kind: 'stop', stopId: 's1' }, type: 'food' }),
      cost({ currency: 'EUR', value: 17.77, markupOverride: 7, location: { kind: 'stop', stopId: 's2' }, type: 'tours' }),
      cost({ currency: 'JPY', value: 12345, location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' }, type: 'transfer' }),
      cost({ value: 9.99, splitType: 'subset', assignedCoupleIds: ['c1', 'c3'], location: { kind: 'trip' } }),
      cost({ value: 5.01, splitType: 'individual', assignedCoupleIds: ['c2'] }),
    ];
    const b = run(costs, { markup: 3 });
    const total = getTripTotal(buildSummary(couples, costs, 3, rates, 'USD'));
    expect(b.total).not.toBeNull();
    expect(b.total).toBeCloseTo(total!, 2);
    expect(sumCents(b.byLocation)).toBe(cents(b.total));
    expect(sumCents(b.byType)).toBe(cents(b.total));
    expect(sumCents(b.byGroup)).toBe(cents(b.total));
    for (const rows of [b.byLocation, b.byType]) {
      couples.forEach((_, g) => {
        expect(rows.reduce((s, r) => s + cents(r.byGroup[g]!.amount), 0)).toBe(cents(b.byGroup[g]!.amount));
      });
      rows.forEach((r) => expect(r.byGroup.reduce((s, x) => s + cents(x.amount), 0)).toBe(cents(r.amount)));
    }
  });

  it('orders rows by route, legs, whole trip, unassigned; type view has untyped last', () => {
    const b = run([
      cost({ location: { kind: 'trip' } }),
      cost({}),
      cost({ location: { kind: 'leg', fromStopId: 's2', toStopId: 's3' } }),
      cost({ location: { kind: 'stop', stopId: 's3' }, type: 'food' }),
      cost({ location: { kind: 'stop', stopId: 's1' }, type: 'accommodation' }),
    ]);
    expect(b.byLocation.map((r) => r.key)).toEqual([
      'stop:s1', 'stop:s3', 'leg:s2>s3', 'trip', 'unassigned',
    ]);
    expect(b.byType.map((r) => r.key)).toEqual(['type:accommodation', 'type:food', 'type:untyped']);
    expect(b.byLocation[1]!.stopIndex).toBe(2);
  });

  it('keeps repeat stops separate', () => {
    const b = run([
      cost({ location: { kind: 'stop', stopId: 's1' } }),
      cost({ location: { kind: 'stop', stopId: 's3' } }),
    ]);
    expect(b.byLocation.filter((r) => r.kind === 'stop')).toHaveLength(2);
  });

  it('date overrides do not change allocation', () => {
    const base = cost({ location: { kind: 'stop', stopId: 's1' } });
    const a = run([base]);
    const d = run([{ ...base, date: '2030-01-01' }]);
    expect(d).toEqual(a);
  });

  it('dangling links go to Unassigned', () => {
    const b = run([
      cost({ location: { kind: 'stop', stopId: 'gone' } }),
      cost({ location: { kind: 'leg', fromStopId: 's1', toStopId: 'gone' } }),
    ]);
    expect(b.byLocation.map((r) => r.kind)).toEqual(['unassigned']);
    expect(b.unassignedCount).toBe(2);
    expect(cents(b.byLocation[0]!.amount)).toBe(cents(b.total));
  });

  it('excludes and reports costs with no valid group', () => {
    const orphan = cost({ splitType: 'individual', assignedCoupleIds: ['gone'], location: { kind: 'trip' } });
    const ok = cost({ location: { kind: 'trip' } });
    const b = run([orphan, ok]);
    expect(b.excludedCostIds).toEqual([orphan.id]);
    expect(b.total).toBe(100);
    expect(sumCents(b.byLocation)).toBe(10000);
    expect(b.unassignedCount).toBe(0);
  });

  it('zero groups gives null total', () => {
    const c = cost();
    const b = run([c], { c: [] });
    expect(b.total).toBeNull();
    expect(b.excludedCostIds).toEqual([c.id]);
    expect(b.byLocation).toEqual([]);
  });

  it('missing rates null affected rows and total, with currency list', () => {
    const b = run([
      cost({ currency: 'XYZ', location: { kind: 'stop', stopId: 's1' } }),
      cost({ location: { kind: 'stop', stopId: 's2' } }),
    ]);
    expect(b.total).toBeNull();
    expect(b.missingRateCurrencies).toEqual(['XYZ']);
    expect(b.byLocation.find((r) => r.key === 'stop:s1')!.amount).toBeNull();
    expect(b.byLocation.find((r) => r.key === 'stop:s1')!.byGroup.every((g) => g.amount === null)).toBe(true);
    expect(b.byLocation.find((r) => r.key === 'stop:s2')!.amount).toBe(100);
    expect(b.byType[0]!.amount).toBeNull();
  });

  it('missing target rate is reported', () => {
    const b = run([cost()], { target: 'CHF' });
    expect(b.total).toBeNull();
    expect(b.missingRateCurrencies).toEqual(['CHF']);
  });

  it('transfer cost with a leg is nothing special', () => {
    const b = run([cost({ type: 'transfer', location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } })]);
    expect(b.byLocation.map((r) => r.key)).toEqual(['leg:s1>s2']);
    expect(b.byType.map((r) => r.key)).toEqual(['type:transfer']);
    expect(b.total).toBe(100);
  });

  it('has no markup-related keys', () => {
    const b = run([cost({ markupOverride: 10, location: { kind: 'trip' } })], { markup: 5 });
    expect(keys(b).filter((k) => /markup/i.test(k))).toEqual([]);
    expect(b.total).toBe(110);
  });
});
