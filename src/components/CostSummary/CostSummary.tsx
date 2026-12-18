import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useTripStore } from '@/store/tripStore';
import { buildCostBreakdown, buildSummary, getTripTotal } from '@/lib/calculations';
import { getTripCurrencies } from '@/store/types';
import { useTripRates } from '@/features/currency/useTripRates';
import Select from '@/components/Select/Select';
import CoupleCard from '../CoupleCard';
import CostBreakdown from '@/components/CostBreakdown';
import { SummaryMark, SummaryEmptyArt } from '@/components/SectionArt';
import { useSettingsStore } from '@/store/settingsStore';
import { activeLocale } from '@/i18n/format';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@/i18n/format';
import { buildClientSummary, type InternalSummaryNotes } from '@/features/trip/clientSummary';

const TripPrintView = lazy(() => import('@/components/TripPrintView'));

// Rates are dated in UTC, so the prepared date uses the UTC day too: both then share one calendar.
function todayDateOnly() {
  return new Date().toISOString().slice(0, 10);
}

function formatRateDate(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString(activeLocale(), { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function formatFetchTime(isoStr: string, hour12: boolean) {
  return new Date(isoStr).toLocaleTimeString(activeLocale(), { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12 });
}

/** 1-based position of each name among groups sharing it; undefined for unique names. */
function getDuplicateNameOrdinals(names: string[]): Array<number | undefined> {
  const key = (name: string) => name.trim().toLocaleLowerCase();
  const totals = new Map<string, number>();
  for (const name of names) totals.set(key(name), (totals.get(key(name)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return names.map((name) => {
    const k = key(name);
    const ordinal = (seen.get(k) ?? 0) + 1;
    seen.set(k, ordinal);
    return (totals.get(k) ?? 0) > 1 ? ordinal : undefined;
  });
}

export default function CostSummary() {
  const { t } = useTranslation();
  const clockFormat = useSettingsStore((s) => s.clockFormat);
  const couples = useTripStore((s) => s.couples);
  const costs = useTripStore((s) => s.costs);
  const globalMarkup = useTripStore((s) => s.globalMarkup);
  const exchangeRates = useTripStore((s) => s.exchangeRates);
  const stops = useTripStore((s) => s.stops);
  const region = useTripStore((s) => s.region);
  const targetCurrency = useTripStore((s) => s.targetCurrency);
  const extraCurrencies = useTripStore((s) => s.extraCurrencies);
  const hydrateExchangeRates = useTripStore((s) => s.hydrateExchangeRates);
  const setTargetCurrency = useTripStore((s) => s.setTargetCurrency);

  const tripName = useTripStore((s) => s.tripName) ?? '';
  const tripStartDate = useTripStore((s) => s.tripStartDate) ?? '';
  const tripEndDate = useTripStore((s) => s.tripEndDate) ?? '';

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [printOpenedOn, setPrintOpenedOn] = useState<string | null>(null);
  const printButtonRef = useRef<HTMLButtonElement | null>(null);

  const tripCurrencies = useMemo(
    () => getTripCurrencies({ region, extraCurrencies, costs, targetCurrency }),
    [region, extraCurrencies, costs, targetCurrency]
  );
  const tripRatesQuery = useTripRates(tripCurrencies);

  useEffect(() => {
    if (tripRatesQuery.data) {
      hydrateExchangeRates(tripRatesQuery.data);
    }
  }, [tripRatesQuery.data, hydrateExchangeRates]);

  const summaries = useMemo(
    () => buildSummary(couples, costs, globalMarkup, exchangeRates, targetCurrency),
    [couples, costs, globalMarkup, exchangeRates, targetCurrency]
  );

  const tripTotal = getTripTotal(summaries);
  const duplicateOrdinals = useMemo(() => getDuplicateNameOrdinals(summaries.map((summary) => summary.coupleName)), [summaries]);

  const breakdown = useMemo(
    () => buildCostBreakdown({ couples, costs, stops, globalMarkup, exchangeRates, targetCurrency }),
    [couples, costs, stops, globalMarkup, exchangeRates, targetCurrency]
  );

  const ratesDate = tripRatesQuery.data?.updatedAt ?? null;

  // Built only while the print view is open; the client summary never carries costs or markup.
  const printData = useMemo(() => {
    if (printOpenedOn === null) return null;
    const used = new Set(costs.map((c) => c.currency));
    used.add(targetCurrency);
    const ratesManual = exchangeRates.some((r) => r.isOverridden && used.has(r.currency));
    // Never print a rates date later than the prepared date; fall back to the "date unknown" note.
    const datedRates = ratesDate !== null && ratesDate <= printOpenedOn ? ratesDate : null;
    const notes: InternalSummaryNotes = {
      preparedOn: printOpenedOn,
      ratesDate: datedRates,
      ratesManual,
      ratesUndated: datedRates === null && !ratesManual && used.size > 1,
    };
    const trip = { tripName, tripStartDate, tripEndDate, stops };
    return {
      internal: { ...trip, costs, globalMarkup, breakdown, notes },
      client: buildClientSummary(breakdown, trip, notes),
    };
  }, [printOpenedOn, costs, targetCurrency, exchangeRates, ratesDate, tripName, tripStartDate, tripEndDate, stops, globalMarkup, breakdown]);

  const currenciesUsed = useMemo(
    () => new Set(costs.map((c) => c.currency)).size,
    [costs]
  );

  return (
    <div className="card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <SummaryMark className="section-heading-mark" />
          <h2 id="cost-summary-heading" className="card-title">{t('costSummary')}</h2>
          <span aria-hidden="true" style={{ color: 'var(--text-3)', fontWeight: 700 }}>
            ·
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 700 }}>
            {t('groupCount', { count: couples.length })}
            {currenciesUsed > 0 && ` · ${t('currencyCount', { count: currenciesUsed })}`}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label
            htmlFor="target-currency-select"
            style={{ fontSize: 13, color: 'var(--text-2)', fontWeight: 600 }}
          >
            {t('convertTo')}
          </label>
          <Select
            id="target-currency-select"
            data-testid="target-currency-select"
            className="tool-input"
            style={{ width: 'auto', fontSize: 12, padding: '2px 8px', lineHeight: 1.1, minHeight: 28 }}
            value={targetCurrency}
            options={tripCurrencies}
            onChange={setTargetCurrency}
            aria-label={t('convertTo')}
          />
        </div>
      </div>
      <div className="card-body" style={{ padding: '15px 16px' }}>
        {summaries.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><SummaryEmptyArt /></div>
            <div className="empty-state-text">{t('noSummary')}</div>
            <div className="empty-state-sub">{t('summaryEmptyHelp')}</div>
          </div>
        ) : (
          <div className="s-cards">
            {summaries.map((summary, index) => (
              <CoupleCard
                key={summary.coupleId}
                summary={summary}
                duplicateOrdinal={duplicateOrdinals[index]}
                share={tripTotal !== null && tripTotal !== 0 && summary.grandTotal !== null
                  ? summary.grandTotal / tripTotal
                  : undefined}
              />
            ))}
          </div>
        )}

        {tripTotal !== null && (
          <div
            data-testid="trip-total"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              borderTop: '1px solid var(--border)',
              marginTop: 12,
              padding: '14px 0',
            }}
          >
            <span>{t('tripTotal')}</span>
            <strong>{formatCurrency(tripTotal, targetCurrency)}</strong>
          </div>
        )}

        {costs.length > 0 && (
          <CostBreakdown breakdown={breakdown} stops={stops} costCount={costs.length} lockOpen={printOpenedOn !== null}>
            <div className="print-open-row">
              <button
                ref={printButtonRef}
                type="button"
                className="print-open-btn"
                data-testid="print-open"
                onClick={() => setPrintOpenedOn(todayDateOnly())}
              >
                {t('printSummary')}
              </button>
            </div>
          </CostBreakdown>
        )}
        {printData && (
          <Suspense fallback={null}>
            <TripPrintView
              onClose={() => setPrintOpenedOn(null)}
              returnFocusRef={printButtonRef}
              internal={printData.internal}
              client={printData.client}
            />
          </Suspense>
        )}

        {tripRatesQuery.isPending && (
          <div
            data-testid="rates-loading"
            style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}
          >
            {t('loadingExchangeRates')}
          </div>
        )}

        {tripRatesQuery.isError && (
          <div
            data-testid="rates-error"
            style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}
          >
            <span>{t('liveRatesUnavailable')}</span>
            <button type="button" style={{ fontSize: 12 }} onClick={() => tripRatesQuery.refetch()}>
              {t('retry')}
            </button>
          </div>
        )}

        {tripRatesQuery.data && (
          <div
            data-testid="rates-disclaimer"
            className="rates-disclaimer"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <button
                type="button"
                aria-expanded={detailsOpen}
                aria-controls="rates-details"
                onClick={() => setDetailsOpen((o) => !o)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontSize: 12,
                  color: 'var(--text-2)',
                }}
              >
                <span aria-hidden="true" style={{ fontSize: 10 }}>{detailsOpen ? '▾' : '▸'}</span>
                {t('ratesSourcedFrom')}
              </button>
              <a
                href="https://frankfurter.dev"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: 'var(--text)',
                  fontWeight: 600,
                  fontSize: 12,
                  textDecoration: 'none',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                Frankfurter
              </a>
            </div>
            <div id="rates-details" hidden={!detailsOpen}>
              <p style={{ color: 'var(--text-2)', fontSize: 12, margin: '6px 0 0 14px' }}>
                {t('rateDetailsText', { rateDate: formatRateDate(tripRatesQuery.data.updatedAt), retrievedAt: formatFetchTime(tripRatesQuery.data.fetchedAt, clockFormat === '12h') })}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
