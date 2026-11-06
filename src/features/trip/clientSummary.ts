import { getStopLabels } from '@/store/tripRoute';
import type { BreakdownGroupAmount, BreakdownRow, CostBreakdown, Stop } from '@/store/types';

export interface ClientGroupAmount {
  coupleId: string;
  coupleName: string;
  amount: number;
}

/** One printable line: a total plus the share each group owes. `byGroup` sums to `amount` exactly. */
export interface ClientAmountLine {
  amount: number;
  byGroup: ClientGroupAmount[];
}

export interface ClientStopLine extends ClientAmountLine {
  key: string;
  label: string;
}

export interface ClientSummaryNotes {
  /** Date the summary was prepared (YYYY-MM-DD). */
  preparedOn: string;
  /** Date of the exchange rates in use (YYYY-MM-DD), or null when not known. */
  ratesDate: string | null;
}

/** Notes for the internal sheet and preflight; the rate-handling flags never reach the client sheet. */
export interface InternalSummaryNotes extends ClientSummaryNotes {
  /** Some rate in use was set by hand. */
  ratesManual: boolean;
  /** Several currencies are involved but the rates carry no date. */
  ratesUndated: boolean;
}

/**
 * Everything a client-facing printout may show. Deliberately has no cost names, no individual cost
 * prices and no markup fields: the client sheet receives only this object.
 */
export interface ClientSummary {
  tripName: string;
  startDate: string | null;
  endDate: string | null;
  /** Stop labels in route order. */
  route: string[];
  /** Stops that have costs, in route order. */
  stops: ClientStopLine[];
  /** All legs combined; null when there are none. */
  travel: ClientAmountLine | null;
  /** Whole trip + Unassigned combined; null when there are none. */
  general: ClientAmountLine | null;
  /** Per-group totals; they sum to `total`. */
  groups: ClientGroupAmount[];
  total: number;
  currency: string;
  notes: ClientSummaryNotes;
}

export interface ClientSummaryTrip {
  tripName: string;
  tripStartDate?: string;
  tripEndDate?: string;
  stops: Stop[];
}

const toCents = (value: number) => Math.round(value * 100);

/** Sums rows per group in integer cents so the combined line reconciles exactly. Null if any amount is missing. */
function combine(rows: BreakdownRow[], groups: BreakdownGroupAmount[]): ClientAmountLine | null {
  const cents = groups.map(() => 0);
  for (const row of rows) {
    for (let g = 0; g < groups.length; g++) {
      const amount = row.byGroup[g]?.amount;
      if (amount === null || amount === undefined) return null;
      cents[g]! += toCents(amount);
    }
  }
  return {
    amount: cents.reduce((s, v) => s + v, 0) / 100,
    byGroup: groups.map((g, i) => ({ coupleId: g.coupleId, coupleName: g.coupleName, amount: cents[i]! / 100 })),
  };
}

/** Builds the client-safe summary; null when the total is unavailable (no groups or a missing rate). */
export function buildClientSummary(
  breakdown: CostBreakdown,
  trip: ClientSummaryTrip,
  notes: ClientSummaryNotes
): ClientSummary | null {
  if (breakdown.total === null) return null;
  const groups: ClientGroupAmount[] = [];
  for (const g of breakdown.byGroup) {
    if (g.amount === null) return null;
    groups.push({ coupleId: g.coupleId, coupleName: g.coupleName, amount: g.amount });
  }

  const labels = getStopLabels(trip.stops);
  const stopLines: ClientStopLine[] = [];
  for (const row of breakdown.byLocation.filter((r) => r.kind === 'stop')) {
    const line = combine([row], breakdown.byGroup);
    if (!line) return null;
    stopLines.push({ key: row.key, label: labels.get(row.stopId ?? '') ?? '', ...line });
  }
  const travelRows = breakdown.byLocation.filter((r) => r.kind === 'leg');
  const generalRows = breakdown.byLocation.filter((r) => r.kind === 'trip' || r.kind === 'unassigned');
  const travel = travelRows.length > 0 ? combine(travelRows, breakdown.byGroup) : null;
  const general = generalRows.length > 0 ? combine(generalRows, breakdown.byGroup) : null;
  if ((travelRows.length > 0 && !travel) || (generalRows.length > 0 && !general)) return null;

  return {
    tripName: trip.tripName,
    startDate: trip.tripStartDate || null,
    endDate: trip.tripEndDate || null,
    route: trip.stops.map((s) => labels.get(s.id) ?? s.label),
    stops: stopLines,
    travel,
    general,
    groups,
    total: breakdown.total,
    currency: breakdown.currency,
    notes: { preparedOn: notes.preparedOn, ratesDate: notes.ratesDate },
  };
}
