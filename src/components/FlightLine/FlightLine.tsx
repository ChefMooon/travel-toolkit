import type { CSSProperties } from 'react';
import { ARC_PATH, LINE_PATH, arcAngle, arcPoint, planeT, stopPoints } from './flightPath';

export interface FlightLineEndpoint {
  code: string;
  caption?: string;
}

export interface FlightLineProps {
  start: FlightLineEndpoint;
  end: FlightLineEndpoint;
  variant: 'route' | 'conversion';
  /** Intermediate stop count (route variant only). */
  stops?: number;
  /** Caller-localized text such as "+2 stops"; carries the real count even when dots are capped. */
  moreStopsLabel?: string;
  /** Visually hidden description for assistive tech. */
  srLabel: string;
  className?: string;
}

const MAX_DOTS = 5;

function Label({ endpoint, text }: { endpoint: FlightLineEndpoint; text: boolean }) {
  return (
    <span className="flight-line-label">
      {/* Codes (IATA or currency) keep the big monospace look; when either end is longer text such as a city name, both ends use a smaller proportional face so they match and fit. */}
      <span className={`flight-line-code${text ? ' flight-line-code--text' : ''}`} title={endpoint.code}>{endpoint.code}</span>
      {endpoint.caption && (
        <small className="flight-line-caption" title={endpoint.caption}>{endpoint.caption}</small>
      )}
    </span>
  );
}

// Trip stops feed this: start/end are the first and last stop, `stops` is the intermediate count.
// Trips with fewer than two stops pass a currency-conversion fallback instead (e.g. CAD -> EUR).
export default function FlightLine({
  start,
  end,
  variant,
  stops,
  moreStopsLabel,
  srLabel,
  className,
}: FlightLineProps) {
  const isRoute = variant === 'route';
  const textMode = start.code.length > 4 || end.code.length > 4;
  const stopCount = isRoute ? Math.max(0, stops ?? 0) : 0;
  const dots = isRoute ? stopPoints(stopCount, MAX_DOTS) : [];
  const hasMore = isRoute && stopCount > 0 && !!moreStopsLabel;
  const mid = arcPoint(isRoute ? planeT(stopCount, MAX_DOTS) : 0.5);
  const planeStyle = {
    '--x': `${mid.x}%`,
    '--y': `${mid.y}px`,
    '--a': `${arcAngle(isRoute ? planeT(stopCount, MAX_DOTS) : 0.5)}deg`,
  } as CSSProperties;

  return (
    <div className={['flight-line', `flight-line--${variant}`, hasMore && 'flight-line--has-more', className].filter(Boolean).join(' ')}>
      <span className="flight-line-sr">{srLabel}</span>
      <Label endpoint={start} text={textMode} />
      <span className="flight-line-arc" aria-hidden="true">
        <svg className="flight-line-svg" viewBox="0 0 100 26" preserveAspectRatio="none" focusable="false">
          <path d={isRoute ? ARC_PATH : LINE_PATH} />
        </svg>
        {isRoute ? (
          <svg className="flight-line-plane" style={planeStyle} viewBox="0 0 24 24" focusable="false">
            <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" />
          </svg>
        ) : (
          <svg className="flight-line-arrow" viewBox="0 0 10 10" focusable="false">
            <path d="M2 1.5 L7.5 5 L2 8.5" />
          </svg>
        )}
        {dots.map((p, i) => (
          <span
            key={i}
            className="flight-line-stop"
            aria-hidden="true"
            style={{ '--x': `${p.x}%`, '--y': `${p.y}px` } as CSSProperties}
          />
        ))}
        {hasMore && (
          <span className="flight-line-more">{moreStopsLabel}</span>
        )}
      </span>
      <Label endpoint={end} text={textMode} />
    </div>
  );
}
