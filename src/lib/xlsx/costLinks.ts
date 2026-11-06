import type { CostEntry, Stop } from '@/store/types';

export type ParsedWhere =
  | { kind: 'blank' }
  | { kind: 'trip' }
  | { kind: 'stop'; key: string }
  | { kind: 'leg'; fromKey: string; toKey: string }
  | { kind: 'invalid' };

/** Case-insensitive: blank, `Trip`, `Stop N`, `Leg N-M`. */
export function parseWhere(raw: unknown): ParsedWhere {
  const text = raw == null ? '' : String(raw).trim();
  if (!text) return { kind: 'blank' };
  if (/^trip$/i.test(text)) return { kind: 'trip' };
  const stop = /^stop\s*(\d+)$/i.exec(text);
  if (stop) return { kind: 'stop', key: String(Number(stop[1])) };
  const leg = /^leg\s*(\d+)\s*[-–]\s*(\d+)$/i.exec(text);
  if (leg) return { kind: 'leg', fromKey: String(Number(leg[1])), toKey: String(Number(leg[2])) };
  return { kind: 'invalid' };
}

/** N is the 1-based stop position; dangling links export blank. */
export function formatWhere(cost: Pick<CostEntry, 'location'>, stops: Stop[]): string {
  const location = cost.location;
  if (!location) return '';
  if (location.kind === 'trip') return 'Trip';
  const indexOf = (id: string) => stops.findIndex((stop) => stop.id === id);
  if (location.kind === 'stop') {
    const i = indexOf(location.stopId);
    return i >= 0 ? `Stop ${i + 1}` : '';
  }
  const from = indexOf(location.fromStopId);
  const to = indexOf(location.toStopId);
  return from >= 0 && to >= 0 && from !== to ? `Leg ${from + 1}-${to + 1}` : '';
}
