import type { TFunction } from 'i18next';
import { formatDateOnly } from '@/i18n/format';
import { getStopLabels, normalizeLocation, resolveCostLocation, type DateRange, type ResolvedCostLocation } from '@/store/tripRoute';
import type { CostLocation, Stop } from '@/store/types';

export const CUSTOM_OPTION = 'custom';

export interface WhereOption {
  value: string;
  label: string;
  /** What choosing this option stores. `undefined` is Unassigned (no key). */
  location: CostLocation | undefined;
}

export function encodeLocation(resolved: ResolvedCostLocation): string {
  if (resolved.kind === 'trip') return 'trip';
  if (resolved.kind === 'stop') return `stop:${resolved.stop.id}`;
  if (resolved.kind === 'leg') return `leg:${resolved.from.id}:${resolved.to.id}`;
  return 'unassigned';
}

function legLabel(from: string, to: string): string {
  return `${from} → ${to}`;
}

/** Drops dangling locations (and canonicalizes) using the same rules as persisted data. */
export function sanitizeLocation(location: CostLocation | undefined, stops: Stop[]): CostLocation | undefined {
  return normalizeLocation(location, stops);
}

/** Short human text for a cost's location, e.g. "Unassigned", "Whole trip", "Paris", "Paris → Lyon". */
export function describeLocation(
  location: CostLocation | undefined,
  stops: Stop[],
  t: TFunction,
  labels: Map<string, string> = getStopLabels(stops)
): string {
  const resolved = resolveCostLocation({ location }, stops);
  if (resolved.kind === 'trip') return t('whereWholeTrip');
  if (resolved.kind === 'stop') return labels.get(resolved.stop.id) ?? resolved.stop.label;
  if (resolved.kind === 'leg') {
    return legLabel(labels.get(resolved.from.id) ?? resolved.from.label, labels.get(resolved.to.id) ?? resolved.to.label);
  }
  return t('whereUnassigned');
}

/**
 * Unassigned, Whole trip, every stop, each adjacent leg, any non-adjacent leg already on the cost,
 * then Custom (needs two stops).
 */
export function buildWhereOptions(stops: Stop[], current: CostLocation | undefined, t: TFunction): WhereOption[] {
  const labels = getStopLabels(stops);
  const label = (stop: Stop) => labels.get(stop.id) ?? stop.label;
  const options: WhereOption[] = [
    { value: 'unassigned', label: t('whereUnassigned'), location: undefined },
    { value: 'trip', label: t('whereWholeTrip'), location: { kind: 'trip' } },
    ...stops.map((stop): WhereOption => ({
      value: `stop:${stop.id}`,
      label: label(stop),
      location: { kind: 'stop', stopId: stop.id },
    })),
  ];
  for (let index = 0; index < stops.length - 1; index++) {
    const from = stops[index]!;
    const to = stops[index + 1]!;
    options.push({
      value: `leg:${from.id}:${to.id}`,
      label: legLabel(label(from), label(to)),
      location: { kind: 'leg', fromStopId: from.id, toStopId: to.id },
    });
  }
  const resolved = resolveCostLocation({ location: current }, stops);
  if (resolved.kind === 'leg') {
    const value = encodeLocation(resolved);
    if (!options.some((option) => option.value === value)) {
      options.push({
        value,
        label: legLabel(label(resolved.from), label(resolved.to)),
        location: { kind: 'leg', fromStopId: resolved.from.id, toStopId: resolved.to.id },
      });
    }
  }
  if (stops.length >= 2) options.push({ value: CUSTOM_OPTION, label: t('whereCustom'), location: undefined });
  return options;
}

export function formatCostDate(value: string, withYear = false): string {
  return formatDateOnly(value, {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

/** "12 Jun" for a single day, "12 Jun – 14 Jun" for a range. */
export function formatCostDateRange(range: DateRange | null, withYear = false): string {
  if (!range) return '';
  const start = formatCostDate(range.start, withYear);
  if (range.start === range.end) return start;
  return `${start} – ${formatCostDate(range.end, withYear)}`;
}
