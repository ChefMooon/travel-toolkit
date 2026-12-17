import type {
  BreakdownGroupAmount,
  BreakdownRow,
  CostBreakdown,
  CostEntry,
  Couple,
  ExchangeRate,
  CoupleSummary,
  CurrencyBreakdown,
  Stop,
} from '@/store/types';
import { COST_ENTRY_TYPES } from '@/store/types';
import { resolveCostLocation } from '@/store/tripRoute';

/**
 * Round half-up to N decimal places.
 * 0.005 → 0.01, 0.004 → 0.00
 */
export function roundHalfUp(value: number, decimals: number = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.floor(value * factor + 0.5) / factor;
}

/**
 * Validate a cost entry for consistency errors.
 * Returns an object with validation status and error message if invalid.
 */
export interface CostValidation {
  isValid: boolean;
  errorMessage: string | null;
}

export function validateCost(cost: CostEntry): CostValidation {
  // Shared costs are always valid
  if (cost.splitType === 'shared') {
    return { isValid: true, errorMessage: null };
  }

  // Individual (solo) costs must have exactly 1 person assigned
  if (cost.splitType === 'individual') {
    if (cost.assignedCoupleIds.length === 0) {
      return {
        isValid: false,
        errorMessage: 'Solo cost must have 1 person assigned',
      };
    }
    return { isValid: true, errorMessage: null };
  }

  // Subset costs must have at least 1 person assigned
  if (cost.splitType === 'subset') {
    if (cost.assignedCoupleIds.length === 0) {
      return {
        isValid: false,
        errorMessage: 'Subset cost must have ≥1 person assigned',
      };
    }
    return { isValid: true, errorMessage: null };
  }

  return { isValid: true, errorMessage: null };
}

export function getEffectiveMarkup(cost: CostEntry, globalMarkup: number): number {
  return cost.markupOverride !== null ? cost.markupOverride : globalMarkup;
}

export function getCostWithMarkup(cost: CostEntry, globalMarkup: number): number {
  const markup = getEffectiveMarkup(cost, globalMarkup);
  return roundHalfUp(cost.value * (1 + markup / 100));
}

/**
 * Split a single cost among the relevant couples.
 * Returns a Map of coupleId → amount.
 */
export function splitCost(
  cost: CostEntry,
  allCouples: Couple[],
  globalMarkup: number
): Map<string, number> {
  const result = new Map<string, number>();
  const totalWithMarkup = cost.value * (1 + getEffectiveMarkup(cost, globalMarkup) / 100);

  let targetCoupleIds: string[];

  switch (cost.splitType) {
    case 'shared':
      targetCoupleIds = allCouples.map(c => c.id);
      break;
    case 'subset':
      targetCoupleIds = cost.assignedCoupleIds.filter(id =>
        allCouples.some(c => c.id === id)
      );
      break;
    case 'individual':
      targetCoupleIds = cost.assignedCoupleIds.slice(0, 1).filter(id =>
        allCouples.some(c => c.id === id)
      );
      break;
  }

  if (targetCoupleIds.length === 0) {
    return result;
  }

  const roundedTotalWithMarkup = roundHalfUp(totalWithMarkup);
  const perCouple = roundHalfUp(totalWithMarkup / targetCoupleIds.length);
  const roundedTotal = roundHalfUp(perCouple * targetCoupleIds.length);
  const remainder = roundHalfUp(roundedTotalWithMarkup - roundedTotal);
  const firstShare = roundHalfUp(perCouple + remainder);

  if (firstShare >= 0 || roundedTotalWithMarkup < 0) {
    targetCoupleIds.forEach((id, i) => {
      result.set(id, i === 0 ? firstShare : perCouple);
    });
  } else {
    const totalCents = Math.round(roundedTotalWithMarkup * 100);
    const baseCents = Math.floor(totalCents / targetCoupleIds.length);
    const extraCentCount = totalCents - baseCents * targetCoupleIds.length;
    targetCoupleIds.forEach((id, i) => {
      result.set(id, (baseCents + (i < extraCentCount ? 1 : 0)) / 100);
    });
  }

  // Ensure all couples not in the target list get 0
  allCouples.forEach(c => {
    if (!result.has(c.id)) {
      result.set(c.id, 0);
    }
  });

  return result;
}

/**
 * Trip total across all couples; null when there are no summaries or any total is unavailable.
 */
export function getTripTotal(summaries: CoupleSummary[]): number | null {
  if (summaries.length === 0 || !summaries.every((summary) => summary.grandTotal !== null)) return null;
  return summaries.reduce((total, summary) => total + (summary.grandTotal ?? 0), 0);
}

/**
 * Build full summary for all couples grouped by currency.
 */
export function buildSummary(
  couples: Couple[],
  costs: CostEntry[],
  globalMarkup: number,
  exchangeRates: ExchangeRate[],
  targetCurrency: string = 'USD'
): CoupleSummary[] {
  // Gather all unique currencies
  const currenciesUsed = [...new Set(costs.map(c => c.currency))];

  const rateMap = new Map(exchangeRates.map(r => [r.currency, r.rateToUSD]));
  if (!rateMap.has('USD')) rateMap.set('USD', 1);

  const rateForTarget = targetCurrency === 'USD' ? 1 : rateMap.get(targetCurrency);

  return couples.map(couple => {
    const currencies: CurrencyBreakdown[] = currenciesUsed.map(currency => {
      const currCosts = costs.filter(c => c.currency === currency);
      let shared = 0;
      let subset = 0;
      let individual = 0;

      currCosts.forEach(cost => {
        const splits = splitCost(cost, couples, globalMarkup);
        const amount = splits.get(couple.id) ?? 0;

        switch (cost.splitType) {
          case 'shared':
            shared = roundHalfUp(shared + amount);
            break;
          case 'subset':
            subset = roundHalfUp(subset + amount);
            break;
          case 'individual':
            individual = roundHalfUp(individual + amount);
            break;
        }
      });

      const subtotal = roundHalfUp(shared + subset + individual);
      const rateForCurrency = rateMap.get(currency);
      const targetEquivalent =
        rateForCurrency !== undefined && rateForTarget !== undefined
          ? roundHalfUp((subtotal * rateForCurrency) / rateForTarget)
          : null;

      return { currency, shared, subset, individual, subtotal, targetEquivalent };
    });

    // Filter out currencies with zero subtotal
    const activeCurrencies = currencies.filter(c => c.subtotal > 0 || currenciesUsed.length <= 1);

    const grandTotal = activeCurrencies.every(c => c.targetEquivalent !== null)
      ? roundHalfUp(activeCurrencies.reduce((sum, c) => sum + (c.targetEquivalent ?? 0), 0))
      : null;

    return {
      coupleId: couple.id,
      coupleName: couple.name,
      colorIndex: couple.colorIndex,
      iconIndex: couple.iconIndex,
      currencies: activeCurrencies.length > 0 ? activeCurrencies : currencies,
      grandTotal,
      targetCurrency,
    };
  });
}

export interface CostBreakdownInput {
  couples: Couple[];
  costs: CostEntry[];
  stops: Stop[];
  globalMarkup: number;
  exchangeRates: ExchangeRate[];
  targetCurrency?: string;
}

interface BucketDef {
  row: Omit<BreakdownRow, 'amount' | 'byGroup'>;
  /** Float amount per group (target currency), index-aligned with couples. */
  cells: number[];
  costCount: number;
  missing: boolean;
}

function toBreakdownRows(
  buckets: BucketDef[],
  couples: Couple[],
  groupCents: (number | null)[],
  anyMissing: boolean
): BreakdownRow[] {
  // cents[b][g]. Each group COLUMN is rounded to cents and its residual is absorbed by that
  // column's largest cell, so column sums equal the summary's group totals exactly. A row is the
  // sum of its cells, so rows sum to the sum of group totals (= the trip total) exactly: both
  // marginals reconcile by construction. With missing rates there is no total to reconcile to, so
  // cells are only rounded individually.
  const cents = buckets.map((b) => b.cells.map((v) => Math.round(roundHalfUp(v) * 100)));
  if (!anyMissing) {
    couples.forEach((_, g) => {
      const target = groupCents[g];
      if (target === null || target === undefined || buckets.length === 0) return;
      const sum = cents.reduce((s, col) => s + col[g]!, 0);
      const residual = target - sum;
      if (residual === 0) return;
      let best = 0;
      buckets.forEach((b, i) => {
        if (Math.abs(b.cells[g]!) > Math.abs(buckets[best]!.cells[g]!)) best = i;
      });
      cents[best]![g]! += residual;
    });
  }
  return buckets.map((b, i) => {
    const byGroup: BreakdownGroupAmount[] = couples.map((c, g) => ({
      coupleId: c.id,
      coupleName: c.name,
      amount: b.missing ? null : cents[i]![g]! / 100,
    }));
    const amount = b.missing ? null : cents[i]!.reduce((s, v) => s + v, 0) / 100;
    return { ...b.row, amount, byGroup };
  });
}

/**
 * One reconciled cost breakdown (by location and by type) for charts, print and the client summary.
 *
 * Allocation uses `splitCost` amounts (markup included) converted to the target currency, so it
 * matches group totals. Costs with no valid group are excluded (reported in `excludedCostIds`).
 * Costs with no/dangling location land in Unassigned; date overrides never affect allocation.
 * Output exposes only bucket totals, never markup values or per-cost prices.
 *
 * Reconciliation: see `toBreakdownRows`. `total` is rounded to cents to remove float noise.
 * If a needed exchange rate is missing, `total` and every affected row are null (rows from
 * unaffected buckets stay numeric but are not reconciled).
 */
export function buildCostBreakdown(input: CostBreakdownInput): CostBreakdown {
  const { couples, costs, stops, globalMarkup, exchangeRates } = input;
  const currency = input.targetCurrency ?? 'USD';

  const rateMap = new Map(exchangeRates.map((r) => [r.currency, r.rateToUSD]));
  if (!rateMap.has('USD')) rateMap.set('USD', 1);
  const targetRate = rateMap.get(currency);

  const summaries = buildSummary(couples, costs, globalMarkup, exchangeRates, currency);

  const excludedCostIds: string[] = [];
  const included: { cost: CostEntry; splits: Map<string, number> }[] = [];
  for (const cost of costs) {
    const splits = splitCost(cost, couples, globalMarkup);
    if (splits.size === 0) excludedCostIds.push(cost.id);
    else included.push({ cost, splits });
  }

  const missingSet = new Set<string>();
  for (const { cost } of included) {
    if (!rateMap.has(cost.currency)) missingSet.add(cost.currency);
  }
  if (included.length > 0 && targetRate === undefined) missingSet.add(currency);
  const missingRateCurrencies = [...missingSet];
  const anyMissing = missingRateCurrencies.length > 0;

  const stopIndex = new Map(stops.map((s, i) => [s.id, i]));
  const makeBucket = (row: BucketDef['row']): BucketDef => ({
    row,
    cells: couples.map(() => 0),
    costCount: 0,
    missing: false,
  });

  const addTo = (bucket: BucketDef, cost: CostEntry, splits: Map<string, number>) => {
    bucket.costCount++;
    const rate = rateMap.get(cost.currency);
    if (rate === undefined || targetRate === undefined) {
      bucket.missing = true;
      return;
    }
    couples.forEach((c, g) => {
      bucket.cells[g]! += ((splits.get(c.id) ?? 0) * rate) / targetRate;
    });
  };

  // Location view.
  const stopBuckets = new Map<string, BucketDef>();
  const legBuckets = new Map<string, BucketDef>();
  const tripBucket = makeBucket({ key: 'trip', kind: 'trip' });
  const unassignedBucket = makeBucket({ key: 'unassigned', kind: 'unassigned' });
  let unassignedCount = 0;

  // Type view.
  const typeBuckets = new Map<string, BucketDef>();

  for (const { cost, splits } of included) {
    const resolved = resolveCostLocation(cost, stops);
    if (resolved.kind === 'stop') {
      let b = stopBuckets.get(resolved.stop.id);
      if (!b) {
        b = makeBucket({
          key: `stop:${resolved.stop.id}`,
          kind: 'stop',
          stopId: resolved.stop.id,
          stopIndex: stopIndex.get(resolved.stop.id)!,
        });
        stopBuckets.set(resolved.stop.id, b);
      }
      addTo(b, cost, splits);
    } else if (resolved.kind === 'leg') {
      const key = `leg:${resolved.from.id}>${resolved.to.id}`;
      let b = legBuckets.get(key);
      if (!b) {
        b = makeBucket({
          key,
          kind: 'leg',
          fromStopId: resolved.from.id,
          toStopId: resolved.to.id,
          fromStopIndex: stopIndex.get(resolved.from.id)!,
          toStopIndex: stopIndex.get(resolved.to.id)!,
        });
        legBuckets.set(key, b);
      }
      addTo(b, cost, splits);
    } else if (resolved.kind === 'trip') {
      addTo(tripBucket, cost, splits);
    } else {
      unassignedCount++;
      addTo(unassignedBucket, cost, splits);
    }

    const typeId = cost.type ? cost.type : null;
    const typeKey = typeId === null ? 'type:untyped' : `type:${typeId}`;
    let tb = typeBuckets.get(typeKey);
    if (!tb) {
      tb = makeBucket({ key: typeKey, kind: 'type', type: typeId });
      typeBuckets.set(typeKey, tb);
    }
    addTo(tb, cost, splits);
  }

  const groupCents = summaries.map((s) =>
    s.grandTotal === null ? null : Math.round(roundHalfUp(s.grandTotal) * 100)
  );
  const rawTotal = anyMissing ? null : getTripTotal(summaries);
  const total = rawTotal === null ? null : roundHalfUp(rawTotal);

  const sortedLegs = [...legBuckets.values()].sort(
    (a, b) =>
      a.row.fromStopIndex! - b.row.fromStopIndex! || a.row.toStopIndex! - b.row.toStopIndex!
  );
  const sortedStops = [...stopBuckets.values()].sort((a, b) => a.row.stopIndex! - b.row.stopIndex!);
  const locationBuckets: BucketDef[] = [...sortedStops, ...sortedLegs];
  // Whole trip / Unassigned only appear when non-zero (or unpriceable).
  for (const b of [tripBucket, unassignedBucket]) {
    if (b.costCount > 0 && (b.missing || b.cells.some((v) => roundHalfUp(v) !== 0))) {
      locationBuckets.push(b);
    }
  }

  const typeOrder = new Map(COST_ENTRY_TYPES.map((t, i) => [`type:${t.id}`, i]));
  const sortedTypes = [...typeBuckets.values()]
    .map((b, seen) => ({ b, seen }))
    .sort((x, y) => {
      const rank = (k: string) => (k === 'type:untyped' ? Infinity : (typeOrder.get(k) ?? 1000));
      const rx = rank(x.b.row.key);
      const ry = rank(y.b.row.key);
      return rx === ry ? x.seen - y.seen : rx < ry ? -1 : 1;
    })
    .map((x) => x.b);

  // Zero groups: nothing can be allocated, so there are no rows.
  const byLocation = toBreakdownRows(locationBuckets, couples, groupCents, anyMissing);
  const byType = toBreakdownRows(sortedTypes, couples, groupCents, anyMissing);

  const byGroup: BreakdownGroupAmount[] = couples.map((c, g) => ({
    coupleId: c.id,
    coupleName: c.name,
    amount: anyMissing || groupCents[g] === null ? null : groupCents[g]! / 100,
  }));

  return {
    total,
    currency,
    byLocation,
    byType,
    byGroup,
    excludedCostIds,
    missingRateCurrencies,
    unassignedCount,
  };
}

export function formatCurrency(amount: number, currencyCode: string): string {
  const symbols: Record<string, string> = {
    EUR: '€', USD: '$', GBP: '£', MXN: 'MX$', JPY: '¥',
    CAD: 'C$', AUD: 'A$', CHF: 'CHF ', SGD: 'S$', HKD: 'HK$',
    DKK: 'kr ', SEK: 'kr ', NOK: 'kr ', NZD: 'NZ$', BRL: 'R$',
    INR: '₹', THB: '฿', ZAR: 'R',
  };
  const sym = symbols[currencyCode] ?? currencyCode + ' ';
  return `${sym}${amount.toFixed(2)}`;
}
