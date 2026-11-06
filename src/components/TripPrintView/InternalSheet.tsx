import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import CostShareBar, { type CostShareItem } from '@/components/CostShareBar';
import { getStopLabels } from '@/store/tripRoute';
import { getCostWithMarkup } from '@/lib/calculations';
import { formatCurrency, formatNumber } from '@/i18n/format';
import type { InternalSummaryNotes } from '@/features/trip/clientSummary';
import { resolveCostLocation } from '@/store/tripRoute';
import {
  COST_ENTRY_TYPES,
  COUPLE_COLORS,
  getColorThemeValue,
  type BreakdownRow,
  type CostBreakdown,
  type CostEntry,
  type Stop,
} from '@/store/types';
import { formatDateRange, formatSheetDate } from './format';

export interface InternalPrintData {
  tripName: string;
  tripStartDate?: string;
  tripEndDate?: string;
  stops: Stop[];
  costs: CostEntry[];
  globalMarkup: number;
  breakdown: CostBreakdown;
  notes: InternalSummaryNotes;
}

const NEUTRAL = 'var(--text-3)';
const COLOR_KEYS = Object.keys(COUPLE_COLORS).map(Number);
const DASH = '—';

function costLocationKey(cost: CostEntry, stops: Stop[]): string {
  const resolved = resolveCostLocation(cost, stops);
  if (resolved.kind === 'stop') return `stop:${resolved.stop.id}`;
  if (resolved.kind === 'leg') return `leg:${resolved.from.id}>${resolved.to.id}`;
  return resolved.kind;
}

/** Internal sheet: full breakdown with cost names. Never shown to clients. */
export default function InternalSheet({ data, titleId }: { data: InternalPrintData; titleId: string }) {
  const { t } = useTranslation();
  const { breakdown, stops, costs, globalMarkup, notes } = data;
  const { currency, total } = breakdown;
  const money = (amount: number | null) => (amount === null ? DASH : formatCurrency(amount, currency));

  const labels = useMemo(() => getStopLabels(stops), [stops]);
  const stopLabel = (id: string | undefined) => (id ? (labels.get(id) ?? '') : '');
  const typeLabel = (id: string | null | undefined) =>
    id && COST_ENTRY_TYPES.some((entry) => entry.id === id) ? t(`costType_${id}` as 'costType_food') : t('otherCostType');
  const rowLabel = (row: BreakdownRow) => {
    switch (row.kind) {
      case 'stop': return stopLabel(row.stopId);
      case 'leg': return `${stopLabel(row.fromStopId)} → ${stopLabel(row.toStopId)}`;
      case 'trip': return t('whereWholeTrip');
      case 'unassigned': return t('whereUnassigned');
      default: return typeLabel(row.type);
    }
  };

  const toItems = (rows: BreakdownRow[]): CostShareItem[] => {
    const sum = rows.reduce((acc, row) => acc + (row.amount ?? 0), 0);
    return rows.map((row, index) => ({
      key: row.key,
      label: <bdi dir="auto">{rowLabel(row)}</bdi>,
      color:
        row.kind === 'unassigned'
          ? NEUTRAL
          : row.kind === 'type'
            ? (COST_ENTRY_TYPES.find((entry) => entry.id === row.type)?.color ?? NEUTRAL)
            : getColorThemeValue(COLOR_KEYS[index % COLOR_KEYS.length]!, 'light'),
      weight: row.amount ?? 0,
      amountText: money(row.amount),
      percentText:
        row.amount === null ? DASH : formatNumber(sum > 0 ? row.amount / sum : 0, { style: 'percent' }),
    }));
  };

  const excluded = useMemo(() => new Set(breakdown.excludedCostIds), [breakdown.excludedCostIds]);
  const costsByKey = useMemo(() => {
    const map = new Map<string, CostEntry[]>();
    for (const cost of costs) {
      if (excluded.has(cost.id)) continue;
      const key = costLocationKey(cost, stops);
      map.set(key, [...(map.get(key) ?? []), cost]);
    }
    return map;
  }, [costs, stops, excluded]);

  const dates = formatDateRange(data.tripStartDate, data.tripEndDate);
  const route = stops.map((s) => labels.get(s.id) ?? s.label);
  const hasRows = breakdown.byLocation.length > 0;

  return (
    <article className="print-sheet" data-theme="light" data-testid="internal-sheet" aria-labelledby={titleId}>
      <header className="ps-head">
        <h2 id={titleId} className="ps-title" dir="auto">{data.tripName}</h2>
        <p className="ps-sub"><span className="ps-badge">{t('printModeInternal')}</span> {t('printInternalNote')}</p>
        {dates && <p className="ps-meta">{dates}</p>}
        <p className="ps-meta">{t('printPrepared', { date: formatSheetDate(notes.preparedOn) })}</p>
      </header>

      {route.length > 0 && (
        <section>
          <h3 className="ps-h">{t('printRoute')}</h3>
          <p className="ps-route" dir="auto">{route.join(' → ')}</p>
        </section>
      )}

      <section>
        <h3 className="ps-h">{t('printGroupTotals')}</h3>
        <ul className="ps-groups">
          {breakdown.byGroup.map((g) => (
            <li key={g.coupleId}>
              <span dir="auto">{g.coupleName}</span>
              <strong>{money(g.amount)}</strong>
            </li>
          ))}
          <li className="ps-grand">
            <span>{t('tripTotal')}</span>
            <strong data-testid="internal-total">{money(total)}</strong>
          </li>
        </ul>
      </section>

      {hasRows && total !== null && (
        <>
          <section>
            <h3 className="ps-h">{t('breakdownByLocation')}</h3>
            <CostShareBar ariaLabel={t('breakdownTitle')} items={toItems(breakdown.byLocation)} />
          </section>
          <section>
            <h3 className="ps-h">{t('breakdownByType')}</h3>
            <CostShareBar ariaLabel={t('breakdownTitle')} items={toItems(breakdown.byType)} />
          </section>
        </>
      )}

      {hasRows && (
        <section>
          <h3 className="ps-h">{t('printCostsByLocation')}</h3>
          {breakdown.byLocation.map((row) => {
            const rowCosts = costsByKey.get(row.key) ?? [];
            return (
              <div key={row.key} className="ps-loc">
                <h4 className="ps-loc-head">
                  <span dir="auto">{rowLabel(row)}</span>
                  <strong>{money(row.amount)}</strong>
                </h4>
                <ul className="ps-costs">
                  {rowCosts.map((cost) => (
                    <li key={cost.id}>
                      <span dir="auto">{cost.name}</span>
                      <span className="ps-cost-amt">{formatCurrency(getCostWithMarkup(cost, globalMarkup), cost.currency)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      <footer className="ps-foot">
        <p>{t('printAmountsIn', { currency })}</p>
        {notes.ratesDate && <p>{t('printRatesAsOf', { date: formatSheetDate(notes.ratesDate) })}</p>}
        {notes.ratesManual && <p>{t('printRatesManual')}</p>}
        {notes.ratesUndated && <p>{t('printRatesUndated')}</p>}
      </footer>
    </article>
  );
}
