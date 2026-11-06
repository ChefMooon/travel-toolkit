import type { FlightLineEndpoint } from '@/components/FlightLine/FlightLine';
import type { Stop } from '@/store/types';

export interface SlotRoute {
  start: FlightLineEndpoint;
  end: FlightLineEndpoint;
  /** Stops between the first and the last. */
  intermediate: number;
  /** Every stop label in order, e.g. "London → Paris → Rome". */
  routeText: string;
}

function endpoint(stop: Stop): FlightLineEndpoint {
  return stop.code ? { code: stop.code, caption: stop.label } : { code: stop.label };
}

/** A route needs two or more stops; a single stop (or none) is not a route, so callers fall back. */
export function getSlotRoute(stops: readonly Stop[] | undefined): SlotRoute | null {
  const first = stops?.[0];
  const last = stops?.[stops.length - 1];
  if (!stops || stops.length < 2 || !first || !last) return null;
  return {
    start: endpoint(first),
    end: endpoint(last),
    intermediate: stops.length - 2,
    routeText: stops.map((stop) => stop.label).join(' → '),
  };
}
