import type { CSSProperties, ReactNode } from 'react';

export interface CostShareItem {
  key: string;
  label: ReactNode;
  /** Any CSS colour; falls back to a neutral token. */
  color?: string | null;
  /** Relative segment size; non-positive or non-finite values draw no segment. */
  weight: number;
  /** Pre-formatted amount text for the legend. */
  amountText: string;
  /** Pre-formatted percentage text for the legend. */
  percentText: string;
}

interface CostShareBarProps {
  items: readonly CostShareItem[];
  /** Summary read by screen readers for the bar (the legend repeats every value as text). */
  ariaLabel: string;
}

/** A proportional bar plus a legend (as a fragment, so it drops into any container unchanged) that carries every value as text, so it works without colour. */
export default function CostShareBar({ items, ariaLabel }: CostShareBarProps) {
  const style = (item: CostShareItem, extra: Record<string, number> = {}) =>
    ({ '--c': item.color ?? 'var(--text-3)', ...extra }) as CSSProperties;
  return (
    <>
      <div className="dr-bar" role="img" aria-label={ariaLabel}>
        {items
          .filter((item) => Number.isFinite(item.weight) && item.weight > 0)
          .map((item) => (
            <i key={item.key} style={style(item, { '--w': item.weight })} />
          ))}
      </div>
      <ul className="dr-legend">
        {items.map((item) => (
          <li key={item.key} style={style(item)}>
            <span className="dr-swatch" aria-hidden="true" />
            <span>{item.label}</span>
            <span className="dr-amount">{item.amountText}</span>
            <span className="dr-pct">{item.percentText}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
