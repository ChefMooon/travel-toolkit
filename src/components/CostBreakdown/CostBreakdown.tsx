import { useId, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import CostShareBar, { type CostShareItem } from '@/components/CostShareBar';
import { getStopLabels } from '@/store/tripRoute';
import SegmentedControl from '@/components/SegmentedControl';
import { formatCurrency, formatNumber } from '@/i18n/format';
import { useResolvedTheme } from '@/store/theme';
import {
  COST_ENTRY_TYPES,
  COUPLE_COLORS,
  getColorThemeValue,
  type BreakdownRow,
  type CostBreakdown as CostBreakdownData,
  type Stop,
} from '@/store/types';

type View = 'location' | 'type';

interface CostBreakdownProps {
  breakdown: CostBreakdownData;
  stops: Stop[];
  /** Number of cost entries in the trip, to tell "no costs yet" from "nothing to show". */
  costCount: number;
  /** Start expanded; the section is collapsed by default. */
  defaultOpen?: boolean;
  /** Keeps the section expanded (e.g. while the print dialog it opens is showing). */
  lockOpen?: boolean;
  /** Rendered at the end of the expanded body. */
  children?: ReactNode;
}

const NEUTRAL = 'var(--text-3)';
const COLOR_KEYS = Object.keys(COUPLE_COLORS).map(Number);

function percentText(fraction: number) {
  return formatNumber(Number.isFinite(fraction) ? fraction : 0, { style: 'percent' });
}

export default function CostBreakdown({ breakdown, stops, costCount, defaultOpen = false, lockOpen = false, children }: CostBreakdownProps) {
  const { t } = useTranslation();
  const theme = useResolvedTheme();
  const [view, setView] = useState<View>('location');
  const [openState, setOpen] = useState(defaultOpen);
  const open = openState || lockOpen;
  const headingId = useId();
  const bodyId = useId();

  const { currency, total, missingRateCurrencies, excludedCostIds, unassignedCount } = breakdown;
  const rows = view === 'location' ? breakdown.byLocation : breakdown.byType;
  const noGroups = breakdown.byGroup.length === 0;

  const { items, summary } = useMemo(() => {
    const labels = getStopLabels(stops);
    const stopLabel = (id: string | undefined) => (id ? (labels.get(id) ?? '') : '');
    const typeLabel = (id: string | null | undefined) => {
      if (id && COST_ENTRY_TYPES.some((entry) => entry.id === id)) return t(`costType_${id}` as 'costType_food');
      return t('otherCostType');
    };
    const rowLabel = (row: BreakdownRow) => {
      switch (row.kind) {
        case 'stop': return stopLabel(row.stopId);
        case 'leg': return `${stopLabel(row.fromStopId)} → ${stopLabel(row.toStopId)}`;
        case 'trip': return t('whereWholeTrip');
        case 'unassigned': return t('whereUnassigned');
        default: return typeLabel(row.type);
      }
    };
    const rowColor = (row: BreakdownRow, index: number) => {
      if (row.kind === 'unassigned') return NEUTRAL;
      if (row.kind === 'type') return COST_ENTRY_TYPES.find((entry) => entry.id === row.type)?.color ?? NEUTRAL;
      return getColorThemeValue(COLOR_KEYS[index % COLOR_KEYS.length]!, theme);
    };
    const sum = rows.reduce((acc, row) => acc + (row.amount ?? 0), 0);
    const plain = rows.map(rowLabel);
    const items: CostShareItem[] = rows.map((row, index) => ({
      key: row.key,
      label: <bdi dir="auto">{plain[index]}</bdi>,
      color: rowColor(row, index),
      weight: row.amount ?? 0,
      amountText: row.amount === null ? '—' : formatCurrency(row.amount, currency),
      percentText: row.amount === null ? '—' : percentText(sum > 0 ? row.amount / sum : 0),
    }));
    return { items, summary: items.map((item, index) => `${plain[index]} ${item.percentText}`).join(', ') };
  }, [rows, stops, currency, theme, t]);

  let body;
  if (noGroups) {
    body = <p className="cb-note" data-testid="breakdown-no-groups">{t('breakdownNoGroups')}</p>;
  } else if (costCount === 0) {
    body = <p className="cb-note" data-testid="breakdown-no-costs">{t('breakdownNoCosts')}</p>;
  } else if (total === null) {
    body = (
      <p className="cb-note" data-testid="breakdown-missing-rates">
        {missingRateCurrencies.length > 0
          ? t('breakdownMissingRates', { currencies: missingRateCurrencies.join(', ') })
          : t('breakdownUnavailable')}
      </p>
    );
  } else if (items.length === 0) {
    body = <p className="cb-note" data-testid="breakdown-no-costs">{t('breakdownNoCosts')}</p>;
  } else {
    body = (
      <CostShareBar
        ariaLabel={t(view === 'location' ? 'breakdownByLocationLabel' : 'costsByTypeLabel', { items: summary })}
        items={items}
      />
    );
  }

  return (
    <section className={`cb${open ? '' : ' cb-collapsed'}`} aria-labelledby={headingId} data-testid="cost-breakdown">
      <div className="cb-head">
        <h3 id={headingId} className="cb-title">
          <button
            type="button"
            className="cb-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => { if (!lockOpen) setOpen(!open); }}
          >
            <ChevronDown className="cb-chevron" size={16} aria-hidden="true" />
            {t('breakdownTitle')}
          </button>
        </h3>
        {open && (
          <SegmentedControl<View>
            semantics="radio"
            size="sm"
            className="segmented-labelled"
            aria-label={t('breakdownViewLabel')}
            value={view}
            onChange={setView}
            options={[
              { value: 'location', label: t('breakdownByLocation') },
              { value: 'type', label: t('breakdownByType') },
            ]}
          />
        )}
      </div>
      <div
        id={bodyId}
        className={`cb-expand${open ? ' is-open' : ''}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="cb-expand-content">
          <div>
            {body}
            {!noGroups && view === 'location' && unassignedCount > 0 && total !== null && (
              <p className="cb-hint" data-testid="breakdown-unassigned">{t('breakdownUnassignedHint', { count: unassignedCount })}</p>
            )}
            {!noGroups && excludedCostIds.length > 0 && (
              <p className="cb-hint" data-testid="breakdown-excluded">{t('breakdownExcluded', { count: excludedCostIds.length })}</p>
            )}
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
