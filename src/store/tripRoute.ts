import { isValidDateOnly } from '@/lib/dateOnly';
import { MAX_STOPS, MAX_STOP_CODE_LENGTH, MAX_STOP_LABEL_LENGTH } from './types';
import type { CostEntry, CostLocation, Stop } from './types';

export type ResolvedCostLocation =
  | { kind: 'unassigned' }
  | { kind: 'trip' }
  | { kind: 'stop'; stop: Stop }
  | { kind: 'leg'; from: Stop; to: Stop };

export interface DateRange {
  start: string;
  end: string;
}

export type RouteWarning =
  | { type: 'outside-trip-dates'; stopId: string }
  | { type: 'arrive-after-depart'; stopId: string }
  | { type: 'overlap'; fromStopId: string; toStopId: string }
  | { type: 'gap'; fromStopId: string; toStopId: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && isValidDateOnly(value);
}

/** Tolerant parse of untrusted data into a clean, ordered stop list. */
export function normalizeStops(raw: unknown): Stop[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: Stop[] = [];
  for (const item of raw) {
    if (result.length >= MAX_STOPS) break;
    if (!isRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    if (typeof item.label !== 'string') continue;
    const label = item.label.trim().slice(0, MAX_STOP_LABEL_LENGTH).trim();
    if (!label) continue;
    seen.add(item.id);
    const stop: Stop = { id: item.id, label };
    if (typeof item.code === 'string') {
      const code = item.code.trim().slice(0, MAX_STOP_CODE_LENGTH);
      if (code) stop.code = code;
    }
    if (validDate(item.arriveDate)) stop.arriveDate = item.arriveDate;
    if (validDate(item.departDate)) stop.departDate = item.departDate;
    result.push(stop);
  }
  return result;
}

function isValidLocation(value: unknown, stopIds: Set<string>): value is CostLocation {
  if (!isRecord(value)) return false;
  if (value.kind === 'trip') return true;
  if (value.kind === 'stop') return typeof value.stopId === 'string' && stopIds.has(value.stopId);
  if (value.kind === 'leg') {
    return (
      typeof value.fromStopId === 'string' &&
      typeof value.toStopId === 'string' &&
      value.fromStopId !== value.toStopId &&
      stopIds.has(value.fromStopId) &&
      stopIds.has(value.toStopId)
    );
  }
  return false;
}

function canonicalLocation(location: CostLocation): CostLocation {
  if (location.kind === 'stop') return { kind: 'stop', stopId: location.stopId };
  if (location.kind === 'leg') return { kind: 'leg', fromStopId: location.fromStopId, toStopId: location.toStopId };
  return { kind: 'trip' };
}

function normalizeLocationWith(location: unknown, stopIds: Set<string>): CostLocation | undefined {
  return isValidLocation(location, stopIds) ? canonicalLocation(location) : undefined;
}

/** Validates and canonicalizes one location; undefined when malformed or it references a missing stop. */
export function normalizeLocation(location: unknown, stops: Stop[]): CostLocation | undefined {
  return normalizeLocationWith(location, new Set(stops.map((stop) => stop.id)));
}

/** True when both locations are the same canonical value (both undefined counts as the same). */
export function isSameLocation(a: CostLocation | undefined, b: CostLocation | undefined): boolean {
  return JSON.stringify(a && canonicalLocation(a)) === JSON.stringify(b && canonicalLocation(b));
}

/**
 * Drops null/malformed/dangling `location` and invalid/null `date` from costs. Returns the same
 * array (and cost objects) when nothing needs to change.
 */
export function normalizeCostLinks(costs: CostEntry[], stops: Stop[]): CostEntry[] {
  const stopIds = new Set(stops.map((stop) => stop.id));
  let changed = false;
  const next = costs.map((cost) => {
    if (!isRecord(cost)) return cost;
    const hasLocation = 'location' in cost;
    const hasDate = 'date' in cost;
    if (!hasLocation && !hasDate) return cost;
    let result: CostEntry = cost;
    if (hasLocation) {
      const canonical = normalizeLocationWith(cost.location, stopIds);
      if (!canonical) {
        const { location: removed, ...rest } = result;
        void removed;
        result = rest;
      } else if (JSON.stringify(cost.location) !== JSON.stringify(canonical)) {
        result = { ...result, location: canonical };
      }
    }
    if (hasDate && !validDate(cost.date)) {
      const { date: removed, ...rest } = result;
      void removed;
      result = rest;
    }
    if (result !== cost) changed = true;
    return result;
  });
  return changed ? next : costs;
}

/** Stop labels for display; repeated labels get their route position, e.g. "London (1)", "London (3)". */
export function getStopLabels(stops: Stop[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const stop of stops) {
    const key = stop.label.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Map(
    stops.map((stop, index) => [
      stop.id,
      (counts.get(stop.label.trim().toLowerCase()) ?? 0) > 1 ? `${stop.label} (${index + 1})` : stop.label,
    ])
  );
}

/** Dangling references resolve to Unassigned so every reader tolerates them. */
export function resolveCostLocation(cost: Pick<CostEntry, 'location'>, stops: Stop[]): ResolvedCostLocation {
  const location: unknown = cost.location;
  if (!isRecord(location)) return { kind: 'unassigned' };
  if (location.kind === 'trip') return { kind: 'trip' };
  if (location.kind === 'stop') {
    const stop = stops.find((candidate) => candidate.id === location.stopId);
    return stop ? { kind: 'stop', stop } : { kind: 'unassigned' };
  }
  if (location.kind === 'leg') {
    if (location.fromStopId === location.toStopId) return { kind: 'unassigned' };
    const from = stops.find((candidate) => candidate.id === location.fromStopId);
    const to = stops.find((candidate) => candidate.id === location.toStopId);
    return from && to ? { kind: 'leg', from, to } : { kind: 'unassigned' };
  }
  return { kind: 'unassigned' };
}

/**
 * Override first; else a stop's arrive to depart; else a leg's from-stop depart date; else null.
 * A stop with only one date uses it for both ends.
 */
export function getEffectiveCostDate(
  cost: Pick<CostEntry, 'location' | 'date'>,
  stops: Stop[]
): DateRange | null {
  if (validDate(cost.date)) return { start: cost.date, end: cost.date };
  const resolved = resolveCostLocation(cost, stops);
  if (resolved.kind === 'stop') {
    const { arriveDate, departDate } = resolved.stop;
    const start = arriveDate ?? departDate;
    const end = departDate ?? arriveDate;
    return start && end ? { start, end } : null;
  }
  if (resolved.kind === 'leg') {
    const depart = resolved.from.departDate;
    return depart ? { start: depart, end: depart } : null;
  }
  return null;
}

function dayNumber(date: string): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/**
 * Advisory only; never blocks saving. Consecutive stops overlap when the next arrives before the
 * previous departs, and have a gap when the next arrives more than one day after it departs.
 */
export function getRouteWarnings(stops: Stop[], tripStartDate?: string, tripEndDate?: string): RouteWarning[] {
  const warnings: RouteWarning[] = [];
  const rangeStart = tripStartDate && validDate(tripStartDate) ? tripStartDate : '';
  const rangeEnd = tripEndDate && validDate(tripEndDate) ? tripEndDate : '';
  const hasTripRange = !!rangeStart && !!rangeEnd;
  for (const stop of stops) {
    if (stop.arriveDate && stop.departDate && stop.arriveDate > stop.departDate) {
      warnings.push({ type: 'arrive-after-depart', stopId: stop.id });
    }
    if (hasTripRange) {
      const outside = [stop.arriveDate, stop.departDate].some(
        (date) => !!date && (date < rangeStart || date > rangeEnd)
      );
      if (outside) warnings.push({ type: 'outside-trip-dates', stopId: stop.id });
    }
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const prev = stops[i]!;
    const next = stops[i + 1]!;
    const prevEnd = prev.departDate ?? prev.arriveDate;
    const nextStart = next.arriveDate ?? next.departDate;
    if (!prevEnd || !nextStart) continue;
    if (nextStart < prevEnd) warnings.push({ type: 'overlap', fromStopId: prev.id, toStopId: next.id });
    else if (dayNumber(nextStart) - dayNumber(prevEnd) > 1) {
      warnings.push({ type: 'gap', fromStopId: prev.id, toStopId: next.id });
    }
  }
  return warnings;
}
