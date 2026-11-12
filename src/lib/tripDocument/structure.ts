import { normalizeTripDates } from './dates';
import type { DataIssue, Normalized } from './issues';
import { normalizeExtraCurrencies } from '@/store/types';
import type { CostEntry, Stop } from '@/store/types';
import { normalizeCostLinks, normalizeStops } from '@/store/tripRoute';

export function normalizeTripStructure(input: {
  tripStartDate?: unknown; tripEndDate?: unknown; stops?: unknown; extraCurrencies?: unknown; costs?: unknown;
}, fallbackCosts: CostEntry[] = []): Normalized<{
  tripStartDate: string; tripEndDate: string; stops: Stop[]; extraCurrencies: string[]; costs: CostEntry[];
}> {
  const dates = normalizeTripDates(input.tripStartDate, input.tripEndDate);
  const stops = normalizeStops(input.stops);
  const extraCurrencies = normalizeExtraCurrencies(input.extraCurrencies);
  const costs = Array.isArray(input.costs) ? normalizeCostLinks(input.costs as CostEntry[], stops) : fallbackCosts;
  const value = { ...dates.value, stops, extraCurrencies, costs };
  const issues: DataIssue[] = [...dates.issues];
  const coarse = (field: 'stops' | 'extraCurrencies' | 'costs', output: unknown, code: string, path = field) => {
    if (input[field] !== undefined && JSON.stringify(input[field]) !== JSON.stringify(output)) {
      issues.push({ code, path, action: 'repaired' });
    }
  };
  coarse('stops', stops, 'stops-normalized');
  coarse('extraCurrencies', extraCurrencies, 'extra-currencies-normalized');
  coarse('costs', costs, 'cost-links-normalized');
  return { value, issues };
}
