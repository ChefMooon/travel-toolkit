import { describe, expect, it } from 'vitest';
import { normalizeTripStructure } from './structure';

describe('normalizeTripStructure', () => {
  it('passes normalized structure through with no issues', () => {
    const input = { tripStartDate: '2026-01-01', tripEndDate: '2026-01-02', stops: [{ id: 's', label: 'Paris' }], extraCurrencies: ['JPY'], costs: [] };
    expect(normalizeTripStructure(input)).toEqual({ value: input, issues: [] });
  });
  it('drops dangling cost links and reports one coarse issue', () => {
    const costs = [{ id: 'c', name: 'x', currency: 'USD', value: 1, markupOverride: null, splitType: 'shared' as const, assignedCoupleIds: [], sortOrder: 0, location: { kind: 'stop' as const, stopId: 'missing' } }];
    const result = normalizeTripStructure({ stops: [], extraCurrencies: [], costs });
    expect(result.value.costs[0]).not.toHaveProperty('location');
    expect(result.issues).toEqual([{ code: 'cost-links-normalized', path: 'costs', action: 'repaired' }]);
  });
  it('missing structure fields become empty', () => {
    expect(normalizeTripStructure({})).toEqual({ value: { tripStartDate: '', tripEndDate: '', stops: [], extraCurrencies: [], costs: [] }, issues: [] });
  });
});
