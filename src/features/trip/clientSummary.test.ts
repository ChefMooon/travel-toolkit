import { describe, expect, it } from 'vitest';
import { buildCostBreakdown } from '@/lib/calculations';
import { buildClientSummary } from './clientSummary';
import type { CostEntry, Couple, ExchangeRate, Stop } from '@/store/types';

const couples: Couple[] = [
  { id: 'c1', name: 'One', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
  { id: 'c2', name: 'Two', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
  { id: 'c3', name: 'Three', colorIndex: 3, iconIndex: 3, sortOrder: 2 },
];
const stops: Stop[] = [
  { id: 's1', label: 'Paris' },
  { id: 's2', label: 'Lyon' },
  { id: 's3', label: 'Paris' },
];
const rates: ExchangeRate[] = [
  { currency: 'USD', rateToUSD: 1 },
  { currency: 'EUR', rateToUSD: 1.0837 },
];
const notes = { preparedOn: '2026-11-06', ratesDate: null, ratesManual: false, ratesUndated: false };

let n = 0;
const cost = (o: Partial<CostEntry>): CostEntry => {
  n++;
  return { id: `k${n}`, name: `n${n}`, currency: 'EUR', value: 33.33, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: n, ...o };
};
const cents = (v: number) => Math.round(v * 100);

describe('buildClientSummary', () => {
  const costs = [
    cost({ value: 101.01, location: { kind: 'stop', stopId: 's1' } }),
    cost({ value: 77.77, location: { kind: 'stop', stopId: 's3' } }),
    cost({ value: 19.99, location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } }),
    cost({ value: 5.55, location: { kind: 'leg', fromStopId: 's2', toStopId: 's3' } }),
    cost({ value: 12.34, location: { kind: 'trip' } }),
    cost({ value: 8.88 }),
    cost({ value: 3.33, splitType: 'subset', assignedCoupleIds: ['c1', 'c3'] }),
  ];
  const breakdown = buildCostBreakdown({ couples, costs, stops, globalMarkup: 13, exchangeRates: rates, targetCurrency: 'USD' });
  const summary = buildClientSummary(breakdown, { tripName: 'T', tripStartDate: '2026-01-02', tripEndDate: '', stops }, notes)!;

  it('drops internal rate-handling flags from the client notes', () => {
    const flagged = { ...notes, ratesManual: true, ratesUndated: true };
    const s = buildClientSummary(breakdown, { tripName: 'T', stops }, flagged)!;
    expect(s.notes).toEqual({ preparedOn: '2026-11-06', ratesDate: null });
  });

  it('reconciles stop rows + Travel + General to the total', () => {
    const lines = [...summary.stops, summary.travel!, summary.general!];
    expect(lines.reduce((s, l) => s + cents(l.amount), 0)).toBe(cents(summary.total));
    expect(summary.total).toBe(breakdown.total);
  });

  it('reconciles per-group totals to the total and each column', () => {
    expect(summary.groups.reduce((s, g) => s + cents(g.amount), 0)).toBe(cents(summary.total));
    const lines = [...summary.stops, summary.travel!, summary.general!];
    summary.groups.forEach((g, i) => {
      expect(lines.reduce((s, l) => s + cents(l.byGroup[i]!.amount), 0)).toBe(cents(g.amount));
    });
    for (const l of lines) expect(l.byGroup.reduce((s, g) => s + cents(g.amount), 0)).toBe(cents(l.amount));
  });

  it('disambiguates stop labels and keeps dates', () => {
    expect(summary.stops.map((s) => s.label)).toEqual(['Paris (1)', 'Paris (3)']);
    expect(summary.route).toEqual(['Paris (1)', 'Lyon', 'Paris (3)']);
    expect(summary.startDate).toBe('2026-01-02');
    expect(summary.endDate).toBeNull();
  });

  it('exposes no cost or markup fields', () => {
    expect(JSON.stringify(summary)).not.toMatch(/markup|cost/i);
  });

  it('returns null without a total', () => {
    const missing = buildCostBreakdown({ couples, costs: [cost({ currency: 'JPY' })], stops, globalMarkup: 0, exchangeRates: rates, targetCurrency: 'USD' });
    expect(buildClientSummary(missing, { tripName: 'T', stops }, notes)).toBeNull();
    const none = buildCostBreakdown({ couples: [], costs, stops, globalMarkup: 0, exchangeRates: rates, targetCurrency: 'USD' });
    expect(buildClientSummary(none, { tripName: 'T', stops }, notes)).toBeNull();
  });
});
