import { getStopLabels } from '@/store/tripRoute';
import type { Stop } from '@/store/types';

/** Collapsed-summary preview: every label for up to 3 stops, otherwise first, an ellipsis and last. */
export function buildRoutePreview(stops: Stop[]): string[] {
  if (stops.length === 0) return [];
  const labels = getStopLabels(stops);
  const names = stops.map((stop) => labels.get(stop.id) ?? stop.label);
  if (names.length <= 3) return names;
  return [names[0]!, '…', names[names.length - 1]!];
}
