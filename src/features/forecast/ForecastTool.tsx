import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudRain,
  CloudSun,
  Droplets,
  Info,
  MapPin,
  PanelTop,
  Snowflake,
  Sunrise,
  Sun,
  Table2,
  Thermometer,
  Wind,
  UsersRound,
} from 'lucide-react';
import SegmentedControl from '@/components/SegmentedControl';
import { nextActiveIndex } from '@/components/Popover';
import {
  FORECAST_DAILY_PAGE_SIZE,
  getClimateDayPage,
  getClimateTotalDays,
  getLocalTimeAtDestination,
} from './forecastData';
import { getEventsForRange } from './forecastEvents';
import type { ClimateSummary, DailyClimate, ForecastEvent, GeoLocation } from './forecastTypes';
import { FORECAST_GEOCODE_MIN_QUERY_LENGTH, useClimateData, useGeocode } from './useForecast';
import { useForecastStore } from '../../store/forecastStore';
import { useSettingsStore } from '@/store/settingsStore';
import { climateDisplay } from './climateUnits';
import { formatDate, formatDateOnly, formatNumber } from '@/i18n/format';
import { useTranslation } from 'react-i18next';
import ToolPage from '@/components/ToolPage';
import ToolStatus from '@/components/ToolStatus';
import type { TranslationKey } from '@/i18n';
import DatePicker from '@/components/DatePicker/DatePicker';
import { isValidDateOnly } from '@/components/DatePicker/dateUtils';

const FORECAST_GEOCODE_DEBOUNCE_MS = 500;
const NO_SUGGESTIONS: GeoLocation[] = [];

function toInputDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatMonthDay(monthDay: string): string {
  const [monthRaw, dayRaw] = monthDay.split('-');
  const month = Number(monthRaw);
  const day = Number(dayRaw);

  if (!Number.isFinite(month) || !Number.isFinite(day)) {
    return monthDay;
  }

  const date = new Date(Date.UTC(2001, month - 1, day));
  return formatDate(date, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatDailyDate(dateValue: string, includeYear: boolean): string {
  const options: Intl.DateTimeFormatOptions = includeYear
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { month: 'short', day: 'numeric' };
  return formatDateOnly(dateValue, options) || formatMonthDay(dateValue);
}

function formatPopulation(population: number): string {
  return formatNumber(population);
}

function formatClimateValue(value: number): string {
  return formatNumber(value, { maximumFractionDigits: 1 });
}

function isAvailableReading(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function renderClimateMetricValue(
  value: number | null,
  unit: string,
  imperial: boolean,
  unavailableLabel: string,
  formatUnit: (displayUnit: string) => string = (displayUnit) => displayUnit,
  options?: { unitClassName?: string; spaceBeforeUnit?: boolean },
) {
  if (!isAvailableReading(value)) {
    return <span className="forecast-value-unavailable">{unavailableLabel}</span>;
  }

  const converted = climateDisplay(value, unit, imperial);
  return (
    <>
      {formatClimateValue(converted.value)}
      {options?.spaceBeforeUnit ? ' ' : null}
      <span className={options?.unitClassName}>{formatUnit(converted.unit)}</span>
    </>
  );
}

function renderHighLowValue(
  maxC: number | null,
  minC: number | null,
  imperial: boolean,
  unavailableLabel: string,
  options?: { unitClassName?: string; spaceBeforeUnit?: boolean },
) {
  const hasMax = isAvailableReading(maxC);
  const hasMin = isAvailableReading(minC);

  if (!hasMax && !hasMin) {
    return <span className="forecast-value-unavailable">{unavailableLabel}</span>;
  }

  const tempUnit = imperial ? '°F' : '°C';
  const sep = options?.spaceBeforeUnit ? ' ' : null;

  if (hasMax && hasMin) {
    return (
      <span>
        {formatClimateValue(climateDisplay(maxC, '°C', imperial).value)} / {formatClimateValue(climateDisplay(minC, '°C', imperial).value)}
        {sep}
        <span className={options?.unitClassName}>{tempUnit}</span>
      </span>
    );
  }

  if (hasMax) {
    return (
      <span>
        {formatClimateValue(climateDisplay(maxC, '°C', imperial).value)}
        {sep}
        <span className={options?.unitClassName}>{tempUnit}</span> / <span className="forecast-value-unavailable">{unavailableLabel}</span>
      </span>
    );
  }

  return (
    <span>
      <span className="forecast-value-unavailable">{unavailableLabel}</span> / {formatClimateValue(climateDisplay(minC!, '°C', imperial).value)}
      {sep}
      <span className={options?.unitClassName}>{tempUnit}</span>
    </span>
  );
}

function formatHeroTemperaturePart(value: number | null, imperial: boolean, unavailableLabel: string): string {
  if (!isAvailableReading(value)) {
    return unavailableLabel;
  }
  return `${formatClimateValue(climateDisplay(value, '°C', imperial).value)}°`;
}

const metricKeys: Record<string, TranslationKey> = {
  Snowfall: 'forecastSnowfall', Precipitation: 'forecastPrecipitation', 'Avg Mean Temp': 'forecastAvgMeanTemp',
  Rainfall: 'forecastRainfall', 'Total Precipitation': 'forecastTotalPrecipitation', 'Max Wind Speed': 'forecastMaxWindSpeed',
  Sunshine: 'forecastSunshine', Daylight: 'forecastDaylight', 'Max Wind': 'forecastMaxWind',
};

function renderEventDateRange(event: ForecastEvent): string {
  const start = formatMonthDay(event.startDate);
  const end = formatMonthDay(event.endDate);
  if (event.year > 0) {
    return `${start}, ${event.year} - ${end}, ${event.year}`;
  }
  return `${start} - ${end}`;
}

type SummaryMetric = {
  label: string;
  value: number | null;
  unit: string;
  Icon: typeof Thermometer;
};

type DailyMetric = SummaryMetric;

function getDailyPrimaryPrecipMetric(day: DailyClimate): DailyMetric {
  if (day.precipitationDisplay === 'snow') {
    return {
      label: 'Snowfall',
      value: day.snowfallCm,
      unit: 'cm',
      Icon: Snowflake,
    };
  }

  if (day.precipitationDisplay === 'rain') {
    return {
      label: 'Precipitation',
      value: day.precipitationMm,
      unit: 'mm',
      Icon: CloudRain,
    };
  }

  return {
    label: 'Precipitation',
    value: null,
    unit: '',
    Icon: CloudRain,
  };
}

function getDailyDetailMetrics(day: DailyClimate): DailyMetric[] {
  return [
    { label: 'Avg Mean Temp', value: day.tempMeanC, unit: '°C', Icon: Thermometer },
    { label: 'Rainfall', value: day.rainMm, unit: 'mm', Icon: Droplets },
    { label: 'Snowfall', value: day.snowfallCm, unit: 'cm', Icon: Snowflake },
    { label: 'Total Precipitation', value: day.precipitationMm, unit: 'mm', Icon: CloudRain },
    { label: 'Max Wind Speed', value: day.windspeedMaxKmh, unit: 'km/h', Icon: Wind },
  ];
}

function ForecastAttribution() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="forecast-badge forecast-badge-attribution" ref={ref}>
      <button
        type="button"
        className="forecast-badge-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={t('forecastWeatherSourceInfo')}
      >
        {t('forecastWeatherDataFrom')}{' '}
        <a
          href="https://open-meteo.com"
          target="_blank"
          rel="noopener noreferrer"
          className="forecast-badge-link"
          onClick={(e) => e.stopPropagation()}
        >
          Open-Meteo
        </a>
        <Info size={14} strokeWidth={2} />
      </button>
      {open && (
        <div className="forecast-popover" role="tooltip">
          {t('forecastClimateAverages')}
        </div>
      )}
    </div>
  );
}

function ForecastEventDisclaimer() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="forecast-badge" ref={ref}>
      <button
        type="button"
        className="forecast-badge-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={t('forecastEventSourceInfo')}
      >
        <Info size={14} strokeWidth={2} />
      </button>
      {open && (
        <div className="forecast-popover" role="tooltip">
          {t('forecastEventDisclaimer')}
        </div>
      )}
    </div>
  );
}

function DailyBreakdownToggle() {
  const { t } = useTranslation();
  const { dailyBreakdownView, setDailyBreakdownView } = useForecastStore();

  return (
    <SegmentedControl
      semantics="radio"
      size="sm"
      className="forecast-view-toggle"
      aria-label={t('forecastBreakdownView')}
      value={dailyBreakdownView}
      onChange={setDailyBreakdownView}
      options={[
        {
          value: 'table',
          ariaLabel: t('forecastTableView'),
          icon: <Table2 size={14} strokeWidth={2} />,
          label: t('forecastTable'),
        },
        {
          value: 'single-day',
          ariaLabel: t('forecastDayView'),
          icon: <PanelTop size={14} strokeWidth={2} />,
          label: t('forecastDayView'),
        },
      ]}
    />
  );
}

function DailyTableView({ days, showYear }: { days: DailyClimate[]; showYear: boolean }) {
  const { t } = useTranslation();
  const imperial = useSettingsStore((s) => s.measurementSystem === 'imperial');
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const toggleRow = (date: string) => {
    setExpandedDate((prev) => (prev === date ? null : date));
  };

  return (
    <div className="forecast-table" role="table" aria-label={t('forecastDailyBreakdown')}>
      <div className="forecast-table-header" role="row">
        <span role="columnheader">{t('forecastDate')}</span>
        <span role="columnheader">{t('forecastHighLow')}</span>
        <span role="columnheader" className="forecast-table-col-hide">{t('forecastPrecipShort')}</span>
        <span role="columnheader" className="forecast-table-col-hide-sm">{t('forecastSunshine')}</span>
        <span role="columnheader" className="forecast-table-col-hide-sm">{t('forecastDaylight')}</span>
        <span role="columnheader" className="forecast-table-col-expand"><span className="sr-only">{t('forecastExpand')}</span></span>
      </div>
      {days.map((day) => {
        const isExpanded = expandedDate === day.date;
        const precipMetric = getDailyPrimaryPrecipMetric(day);
        const unavailableLabel = t('forecastUnavailable');
        return (
          <div key={day.date} className="forecast-table-row-group">
            <button
              type="button"
              className={`forecast-table-row${isExpanded ? ' is-expanded' : ''}`}
              onClick={() => toggleRow(day.date)}
              role="row"
              aria-expanded={isExpanded}
            >
              <span className="forecast-table-cell" role="cell">
                <CalendarDays size={14} strokeWidth={2} aria-hidden="true" />
                {formatDailyDate(day.date, showYear)}
              </span>
              <span className="forecast-table-cell" role="cell">
                {renderHighLowValue(day.tempMaxC, day.tempMinC, imperial, unavailableLabel, {
                  unitClassName: 'forecast-table-unit',
                  spaceBeforeUnit: true,
                })}
              </span>
              <span className="forecast-table-cell forecast-table-col-hide" role="cell">
                {renderClimateMetricValue(precipMetric.value, precipMetric.unit, imperial, unavailableLabel, undefined, {
                  unitClassName: 'forecast-table-unit',
                  spaceBeforeUnit: true,
                })}
              </span>
              <span className="forecast-table-cell forecast-table-col-hide-sm" role="cell">
                {renderClimateMetricValue(day.sunshineDurationHrs, 'h', imperial, unavailableLabel, undefined, {
                  unitClassName: 'forecast-table-unit',
                  spaceBeforeUnit: true,
                })}
              </span>
              <span className="forecast-table-cell forecast-table-col-hide-sm" role="cell">
                {renderClimateMetricValue(day.daylightDurationHrs, 'h', imperial, unavailableLabel, undefined, {
                  unitClassName: 'forecast-table-unit',
                  spaceBeforeUnit: true,
                })}
              </span>
              <span className="forecast-table-cell forecast-table-col-expand" role="cell">
                <ChevronDown size={16} strokeWidth={2} className={`forecast-table-chevron${isExpanded ? ' is-rotated' : ''}`} />
              </span>
            </button>
            <div className={`forecast-table-expand${isExpanded ? ' is-open' : ''}`} role="row">
              <div className="forecast-table-expand-content">
                {getDailyDetailMetrics(day).map((metric) => (
                  <article key={`${day.date}-${metric.label}`} className="forecast-day-detail-metric">
                    <div className="forecast-summary-metric-image" aria-hidden="true">
                      <metric.Icon size={18} strokeWidth={2} />
                    </div>
                    <p className="forecast-summary-metric-label">{metricKeys[metric.label] ? t(metricKeys[metric.label]!) : metric.label}</p>
                    <p className="forecast-summary-metric-value">
                      {renderClimateMetricValue(metric.value, metric.unit, imperial, unavailableLabel)}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DailySingleDayView({
  days,
  showYear,
  selectedIndex,
  onSelectIndex,
  canGoPrev,
  canGoNext,
  onPrevDay,
  onNextDay,
}: {
  days: DailyClimate[];
  showYear: boolean;
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrevDay: () => void;
  onNextDay: () => void;
}) {
  const { t } = useTranslation();
  const imperial = useSettingsStore((s) => s.measurementSystem === 'imperial');
  const stripRef = useRef<HTMLDivElement>(null);

  const safeSelectedIndex = Math.min(selectedIndex, Math.max(0, days.length - 1));
  const selectedDay = days[safeSelectedIndex];

  useEffect(() => {
    if (!stripRef.current) return;
    const chip = stripRef.current.children[safeSelectedIndex] as HTMLElement | undefined;
    if (chip) {
      const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      chip.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }, [safeSelectedIndex, days]);

  if (!selectedDay) return null;

  const precipMetric = getDailyPrimaryPrecipMetric(selectedDay);
  const selectedLabel = formatDailyDate(selectedDay.date, showYear);
  const unavailableLabel = t('forecastUnavailable');
  const formatHoursUnit = () => t('forecastHoursShort');

  return (
    <div className="forecast-single-day">
      <div className="forecast-day-strip-wrap">
        <button
          type="button"
          className="rule-btn forecast-day-strip-arrow"
          onClick={onPrevDay}
          disabled={!canGoPrev}
          aria-label={t('forecastPreviousDay')}
        >
          <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <div className="forecast-day-strip" ref={stripRef} role="tablist" aria-label={t('forecastSelectDay')}>
          {days.map((day, index) => (
            <button
              key={day.date}
              type="button"
              className={`rule-btn forecast-day-chip${index === safeSelectedIndex ? ' is-active' : ''}`}
              onClick={() => onSelectIndex(index)}
              role="tab"
              aria-selected={index === safeSelectedIndex}
            >
              {formatDailyDate(day.date, showYear)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rule-btn forecast-day-strip-arrow"
          onClick={onNextDay}
          disabled={!canGoNext}
          aria-label={t('forecastNextDay')}
        >
          <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div className="forecast-single-day-panel" role="tabpanel" aria-label={t('forecastForDate', { date: selectedLabel })}>
        <h3 className="forecast-single-day-title">{selectedLabel}</h3>

        <div className="forecast-single-day-primary">
          <article className="forecast-summary-metric">
            <div className="forecast-summary-metric-image" aria-hidden="true">
              <Thermometer size={18} strokeWidth={2} />
            </div>
            <p className="forecast-summary-metric-label">{t('forecastHighLow')}</p>
            <p className="forecast-summary-metric-value">
              {renderHighLowValue(selectedDay.tempMaxC, selectedDay.tempMinC, imperial, unavailableLabel)}
            </p>
          </article>
          <article className="forecast-summary-metric">
            <div className="forecast-summary-metric-image" aria-hidden="true">
              <precipMetric.Icon size={18} strokeWidth={2} />
            </div>
            <p className="forecast-summary-metric-label">{metricKeys[precipMetric.label] ? t(metricKeys[precipMetric.label]!) : precipMetric.label}</p>
            <p className="forecast-summary-metric-value">
              {renderClimateMetricValue(precipMetric.value, precipMetric.unit, imperial, unavailableLabel)}
            </p>
          </article>
          <article className="forecast-summary-metric">
            <div className="forecast-summary-metric-image" aria-hidden="true">
              <CloudSun size={18} strokeWidth={2} />
            </div>
            <p className="forecast-summary-metric-label">{t('forecastSunshine')}</p>
            <p className="forecast-summary-metric-value">
              {renderClimateMetricValue(selectedDay.sunshineDurationHrs, 'hrs', imperial, unavailableLabel, formatHoursUnit)}
            </p>
          </article>
          <article className="forecast-summary-metric">
            <div className="forecast-summary-metric-image" aria-hidden="true">
              <Sunrise size={18} strokeWidth={2} />
            </div>
            <p className="forecast-summary-metric-label">{t('forecastDaylight')}</p>
            <p className="forecast-summary-metric-value">
              {renderClimateMetricValue(selectedDay.daylightDurationHrs, 'hrs', imperial, unavailableLabel, formatHoursUnit)}
            </p>
          </article>
        </div>

        <div className="forecast-single-day-secondary">
          {getDailyDetailMetrics(selectedDay).map((metric) => (
            <article key={metric.label} className="forecast-summary-metric">
              <div className="forecast-summary-metric-image" aria-hidden="true">
                <metric.Icon size={18} strokeWidth={2} />
              </div>
              <p className="forecast-summary-metric-label">{metricKeys[metric.label] ? t(metricKeys[metric.label]!) : metric.label}</p>
              <p className="forecast-summary-metric-value">
                {renderClimateMetricValue(metric.value, metric.unit, imperial, unavailableLabel)}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

function DailyBreakdownSection({
  summary,
  view,
}: {
  summary: ClimateSummary;
  view: 'table' | 'single-day';
}) {
  const { t } = useTranslation();
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const prevPageBtnRef = useRef<HTMLButtonElement>(null);
  const nextPageBtnRef = useRef<HTMLButtonElement>(null);
  const pendingPageFocusRef = useRef<'prev' | 'next' | null>(null);

  const showYear = summary.dateFrom.slice(0, 4) !== summary.dateTo.slice(0, 4);
  const totalDays = getClimateTotalDays(summary);
  const totalPages = Math.max(1, Math.ceil(totalDays / FORECAST_DAILY_PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const pageDays = useMemo(
    () => getClimateDayPage(summary, safePageIndex, FORECAST_DAILY_PAGE_SIZE),
    [summary, safePageIndex],
  );
  const safeSelectedIndex = Math.min(selectedIndex, Math.max(0, pageDays.length - 1));

  useEffect(() => {
    const target = pendingPageFocusRef.current;
    if (!target) return;
    pendingPageFocusRef.current = null;
    if (target === 'next') {
      nextPageBtnRef.current?.focus();
    } else {
      prevPageBtnRef.current?.focus();
    }
  }, [safePageIndex]);

  const goToPage = (nextPage: number, nextSelectedIndex = 0) => {
    const clampedPage = Math.max(0, Math.min(totalPages - 1, nextPage));
    setPageIndex(clampedPage);
    setSelectedIndex(nextSelectedIndex);
  };

  const handlePageButtonClick = (direction: 'prev' | 'next') => {
    const nextPage = direction === 'prev' ? safePageIndex - 1 : safePageIndex + 1;
    const clampedPage = Math.max(0, Math.min(totalPages - 1, nextPage));
    if (direction === 'prev' && clampedPage === 0 && document.activeElement === prevPageBtnRef.current) {
      pendingPageFocusRef.current = 'next';
    } else if (direction === 'next' && clampedPage >= totalPages - 1 && document.activeElement === nextPageBtnRef.current) {
      pendingPageFocusRef.current = 'prev';
    }
    goToPage(clampedPage);
  };

  const canGoPrevDay = safePageIndex > 0 || safeSelectedIndex > 0;
  const canGoNextDay = safePageIndex < totalPages - 1 || safeSelectedIndex < pageDays.length - 1;

  const handlePrevDay = () => {
    if (safeSelectedIndex > 0) {
      setSelectedIndex(safeSelectedIndex - 1);
      return;
    }
    if (safePageIndex > 0) {
      const prevDays = getClimateDayPage(summary, safePageIndex - 1, FORECAST_DAILY_PAGE_SIZE);
      goToPage(safePageIndex - 1, Math.max(0, prevDays.length - 1));
    }
  };

  const handleNextDay = () => {
    if (safeSelectedIndex < pageDays.length - 1) {
      setSelectedIndex(safeSelectedIndex + 1);
      return;
    }
    if (safePageIndex < totalPages - 1) {
      goToPage(safePageIndex + 1, 0);
    }
  };

  const rangeStart = safePageIndex * FORECAST_DAILY_PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalDays, (safePageIndex + 1) * FORECAST_DAILY_PAGE_SIZE);

  return (
    <>
      {totalPages > 1 ? (
        <nav className="forecast-pagination" aria-label={t('forecastDaysPagination')}>
          <button
            ref={prevPageBtnRef}
            type="button"
            className="rule-btn forecast-pagination-btn"
            onClick={() => handlePageButtonClick('prev')}
            disabled={safePageIndex === 0}
            aria-label={t('forecastPreviousPage')}
          >
            <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <span className="forecast-pagination-status" role="status" aria-live="polite">
            {t('forecastPageRange', {
              start: formatNumber(rangeStart),
              end: formatNumber(rangeEnd),
              total: formatNumber(totalDays),
            })}
          </span>
          <button
            ref={nextPageBtnRef}
            type="button"
            className="rule-btn forecast-pagination-btn"
            onClick={() => handlePageButtonClick('next')}
            disabled={safePageIndex >= totalPages - 1}
            aria-label={t('forecastNextPage')}
          >
            <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </nav>
      ) : null}
      {view === 'table' ? (
        <DailyTableView days={pageDays} showYear={showYear} />
      ) : (
        <DailySingleDayView
          days={pageDays}
          showYear={showYear}
          selectedIndex={safeSelectedIndex}
          onSelectIndex={setSelectedIndex}
          canGoPrev={canGoPrevDay}
          canGoNext={canGoNextDay}
          onPrevDay={handlePrevDay}
          onNextDay={handleNextDay}
        />
      )}
    </>
  );
}

export default function ForecastTool() {
  const { t } = useTranslation();
  const clockFormat = useSettingsStore((s) => s.clockFormat);
  const imperial = useSettingsStore((s) => s.measurementSystem === 'imperial');
  const suggestionListId = 'forecast-suggestion-list';
  const today = useMemo(() => new Date(), []);
  const todayInput = useMemo(() => toInputDate(today), [today]);
  const defaultToInput = useMemo(() => toInputDate(addDays(today, 7)), [today]);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<GeoLocation | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dateFrom, setDateFrom] = useState(todayInput);
  const [dateTo, setDateTo] = useState(defaultToInput);
  const [dateFromDraft, setDateFromDraft] = useState(todayInput);
  const [dateToDraft, setDateToDraft] = useState(defaultToInput);
  const [localTime, setLocalTime] = useState('');
  const suggestionListRef = useRef<HTMLUListElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timeoutId = globalThis.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, FORECAST_GEOCODE_DEBOUNCE_MS);

    return () => {
      globalThis.clearTimeout(timeoutId);
    };
  }, [searchInput]);

  useEffect(() => {
    if (!selectedLocation) {
      setLocalTime('');
      return;
    }

    setLocalTime(getLocalTimeAtDestination(selectedLocation.timezone, clockFormat === '12h'));
    const intervalId = globalThis.setInterval(() => {
      setLocalTime(getLocalTimeAtDestination(selectedLocation.timezone, clockFormat === '12h'));
    }, 1000);

    return () => {
      globalThis.clearInterval(intervalId);
    };
  }, [clockFormat, selectedLocation]);

  const { dailyBreakdownView } = useForecastStore();

  const geocodeQuery = useGeocode(debouncedSearch);
  const climateQuery = useClimateData(selectedLocation, dateFrom, dateTo);
  const currentGeocodeQuery = searchInput.trim() === debouncedSearch.trim();
  const geocodeReady = currentGeocodeQuery
    && geocodeQuery.isSuccess
    && !geocodeQuery.isPlaceholderData
    && !geocodeQuery.isFetching
    && !geocodeQuery.isError;
  const geocodeSuggestions = geocodeReady ? geocodeQuery.data ?? NO_SUGGESTIONS : NO_SUGGESTIONS;
  const invalidDateFrom = !isValidDateOnly(dateFromDraft) || dateFromDraft < todayInput;
  const invalidDateTo = !isValidDateOnly(dateToDraft) || dateToDraft < dateFrom;
  const datesMatchDrafts = dateFromDraft === dateFrom && dateToDraft === dateTo;
  const currentClimateData = datesMatchDrafts && selectedLocation
    && climateQuery.data?.location.id === selectedLocation.id
    && climateQuery.data.dateFrom === dateFrom
    && climateQuery.data.dateTo === dateTo
    ? climateQuery.data
    : undefined;

  useEffect(() => {
    setActiveIndex(-1);
  }, [geocodeSuggestions]);

  useEffect(() => {
    if (!showSuggestions) {
      setActiveIndex(-1);
    }
  }, [showSuggestions]);

  useEffect(() => {
    if (activeIndex < 0) {
      return;
    }

    const list = suggestionListRef.current;
    const activeOption = list?.querySelector<HTMLElement>(`#forecast-option-${activeIndex}`);
    if (list && activeOption) {
      const optionTop = activeOption.offsetTop;
      const optionBottom = optionTop + activeOption.offsetHeight;
      if (optionTop < list.scrollTop) list.scrollTop = optionTop;
      else if (optionBottom > list.scrollTop + list.clientHeight) list.scrollTop = optionBottom - list.clientHeight;
    }
  }, [activeIndex]);

  const matchedEvents = useMemo(
    () => (selectedLocation ? getEventsForRange(selectedLocation.name, dateFrom, dateTo) : []),
    [selectedLocation, dateFrom, dateTo],
  );

  const supportMetrics = useMemo<SummaryMetric[]>(() => {
    if (!currentClimateData) {
      return [];
    }

    return [
      { label: 'Precipitation', value: currentClimateData.avgPrecipitationMm, unit: 'mm/day', Icon: CloudRain },
      { label: 'Sunshine', value: currentClimateData.avgSunshineDurationHrs, unit: 'hrs/day', Icon: Sun },
      { label: 'Daylight', value: currentClimateData.avgDaylightDurationHrs, unit: 'hrs/day', Icon: Sunrise },
      { label: 'Rainfall', value: currentClimateData.avgRainMm, unit: 'mm/day', Icon: Droplets },
      { label: 'Snowfall', value: currentClimateData.avgSnowfallCm, unit: 'cm/day', Icon: Snowflake },
      { label: 'Max Wind', value: currentClimateData.avgWindspeedMaxKmh, unit: 'km/h', Icon: Wind },
    ];
  }, [currentClimateData]);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setSelectedLocation(null);
    setShowSuggestions(true);
    setActiveIndex(-1);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedLocation(null);
    setShowSuggestions(false);
    setActiveIndex(-1);
    searchInputRef.current?.focus();
  };

  const handleSelectLocation = (location: GeoLocation) => {
    setSelectedLocation(location);
    setSearchInput(location.displayName);
    setDebouncedSearch(location.displayName);
    setShowSuggestions(false);
    setActiveIndex(-1);
  };

  const handleDestinationKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setShowSuggestions(true);
      const { key } = event;
      setActiveIndex((previousIndex) => nextActiveIndex(key, { current: previousIndex, count: geocodeSuggestions.length, allowNone: true }) ?? -1);
      return;
    }

    if (event.key === 'Enter') {
      if (activeIndex < 0 || activeIndex >= geocodeSuggestions.length) {
        return;
      }

      const selectedSuggestion = geocodeSuggestions[activeIndex];
      if (!selectedSuggestion) {
        return;
      }

      event.preventDefault();
      handleSelectLocation(selectedSuggestion);
      return;
    }

    if (event.key === 'Escape') {
      if (!showSuggestions) {
        return;
      }

      event.preventDefault();
      setShowSuggestions(false);
      setActiveIndex(-1);
    }
  };

  const handleDateFromChange = (value: string) => {
    setDateFromDraft(value);
    if (!isValidDateOnly(value) || value < todayInput) return;
    setDateFrom(value);
    if (isValidDateOnly(dateToDraft) && dateToDraft >= value) {
      setDateTo(dateToDraft);
    } else if (value > dateTo) {
      setDateTo(value);
      if (dateToDraft === dateTo) setDateToDraft(value);
    }
  };

  const handleDateToChange = (value: string) => {
    setDateToDraft(value);
    if (isValidDateOnly(value) && value >= dateFrom) setDateTo(value);
  };

  return (
    <ToolPage route="/forecast" title={t('toolForecast')}>

      <div className="card forecast-search-card">
        <div className="card-header">
          <p className="card-title">{t('forecastSearchDateRange')}</p>
          <ForecastAttribution />
        </div>
        <div className="card-body tool-controls">
          <div className="forecast-location-grid">
            <div className="forecast-search-wrap">
              <label className="tool-field">
                <span className="tool-label">{t('forecastDestination')}</span>
                <div className="forecast-search-input-wrap">
                  <input
                    ref={searchInputRef}
                    className="tool-input"
                    type="text"
                    value={searchInput}
                    onChange={(event) => handleSearchChange(event.target.value)}
                    onKeyDown={handleDestinationKeyDown}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => {
                      globalThis.setTimeout(() => setShowSuggestions(false), 100);
                    }}
                    placeholder={t('forecastSearchCity')}
                    role="combobox"
                    aria-expanded={showSuggestions && geocodeSuggestions.length > 0}
                    aria-haspopup="listbox"
                    aria-autocomplete="list"
                    aria-controls={suggestionListId}
                    aria-activedescendant={activeIndex >= 0 ? `forecast-option-${activeIndex}` : undefined}
                    aria-label={t('forecastSearchDestination')}
                  />
                  {searchInput.length > 0 ? (
                    <button
                      type="button"
                      className="forecast-search-clear"
                      aria-label={t('forecastClearSearch')}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={handleClearSearch}
                    >
                      &#x2715;
                    </button>
                  ) : null}
                </div>
              </label>

              {showSuggestions && geocodeSuggestions.length > 0 ? (
                <ul ref={suggestionListRef} id={suggestionListId} className="forecast-suggestion-list" role="listbox">
                  {geocodeSuggestions.map((option, index) => (
                    <li key={option.id} id={`forecast-option-${index}`} role="option" aria-selected={index === activeIndex}>
                      <button
                        type="button"
                        className={`forecast-suggestion-btn${index === activeIndex ? ' is-active' : ''}`}
                        onMouseDown={() => handleSelectLocation(option)}
                      >
                        <span>{option.displayName}</span>
                        <span className="forecast-suggestion-meta">{formatPopulation(option.population)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <DatePicker
              id="forecast-date-from"
              label={t('forecastDateFrom')}
              value={dateFromDraft}
              minDate={todayInput}
              invalid={invalidDateFrom}
              describedBy={invalidDateFrom ? 'forecast-date-from-error' : undefined}
              onChange={handleDateFromChange}
            />

            <DatePicker
              id="forecast-date-to"
              label={t('forecastDateTo')}
              value={dateToDraft}
              minDate={dateFrom}
              invalid={invalidDateTo}
              describedBy={invalidDateTo ? 'forecast-date-to-error' : undefined}
              onChange={handleDateToChange}
            />
          </div>
          {invalidDateFrom ? <ToolStatus id="forecast-date-from-error" tone="error">{t('forecastInvalidDateFrom')}</ToolStatus> : null}
          {invalidDateTo ? <ToolStatus id="forecast-date-to-error" tone="error">{t('forecastInvalidDateTo')}</ToolStatus> : null}
          {!selectedLocation && searchInput.trim().length >= FORECAST_GEOCODE_MIN_QUERY_LENGTH && (!currentGeocodeQuery || (!geocodeQuery.isError && (geocodeQuery.isFetching || geocodeQuery.isPending || geocodeQuery.isPlaceholderData))) ? (
            <ToolStatus>{t('forecastSearchingDestinations')}</ToolStatus>
          ) : null}
          {!selectedLocation && searchInput.trim().length >= FORECAST_GEOCODE_MIN_QUERY_LENGTH && geocodeReady && geocodeSuggestions.length === 0 ? (
            <ToolStatus>{t('forecastNoMatchingDestinations')}</ToolStatus>
          ) : null}
          {!selectedLocation && searchInput.trim().length >= FORECAST_GEOCODE_MIN_QUERY_LENGTH && currentGeocodeQuery && geocodeQuery.isError ? (
            <ToolStatus tone="error">{t('forecastResolveDestinationError')}</ToolStatus>
          ) : null}
        </div>
      </div>

      {selectedLocation ? (
        <div className="card">
          <div className="card-header">
            <p className="card-title">{t('forecastDestinationSummary')}</p>
          </div>
          <div className="card-body tool-results">
            <div className="forecast-destination-summary" aria-label={t('forecastDestinationSummaryDetails')}>
              <div className="forecast-destination-summary-item">
                <span className="forecast-destination-summary-label">{t('forecastLocalTime')}</span>
                <span className="forecast-destination-summary-value"><Clock3 size={16} aria-hidden="true" /> {localTime}</span>
              </div>
              <div className="forecast-destination-summary-item">
                <span className="forecast-destination-summary-label">{t('forecastTimeZone')}</span>
                <span className="forecast-destination-summary-value">
                  <MapPin size={16} aria-hidden="true" /> <bdi dir="ltr">{selectedLocation.timezone} ({selectedLocation.countryCode})</bdi>
                </span>
              </div>
              <div className="forecast-destination-summary-item">
                <span className="forecast-destination-summary-label">{t('forecastPopulation')}</span>
                <span className="forecast-destination-summary-value">
                  <UsersRound size={16} aria-hidden="true" /> {formatNumber(selectedLocation.population)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {!selectedLocation ? <ToolStatus>{t('forecastSelectDestination')}</ToolStatus> : null}
      {selectedLocation && datesMatchDrafts && (climateQuery.isPending || (climateQuery.isFetching && !currentClimateData)) ? <ToolStatus>{t('forecastLoadingClimate')}</ToolStatus> : null}

      {selectedLocation && datesMatchDrafts && climateQuery.isError ? (
        <div className="card">
          <div className="card-body tool-controls">
            <ToolStatus tone="error">{t('forecastLoadClimateError')}</ToolStatus>
            <button type="button" className="tool-button" onClick={() => climateQuery.refetch()}>
              {t('retry')}
            </button>
          </div>
        </div>
      ) : null}

      {selectedLocation && datesMatchDrafts && matchedEvents.length > 0 ? (
        <div className="card">
          <div className="card-header card-header-inline-mobile">
            <p className="card-title">{t('forecastEventsDuringDates')}</p>
            <ForecastEventDisclaimer />
          </div>
          <div className="card-body tool-results">
            {matchedEvents.map((event) => (
              <article key={event.id} className="forecast-event-card" lang="en">
                <div className="forecast-event-title-row">
                  <h2>{event.name}</h2>
                  <span className="forecast-event-type">{event.type}</span>
                </div>
                <p className="forecast-event-dates">{renderEventDateRange(event)}</p>
                <p>{event.description}</p>
              </article>
            ))}
          </div>
        </div>
      ) : null}

      {currentClimateData ? (
        <>
          <div className="card">
            <div className="card-header">
              <p className="card-title">{t('forecastClimateSummary')}</p>
            </div>
            <div className="card-body tool-results">
              <div className="forecast-summary-hero-layout">
                <article className="forecast-hero-card">
                  <div className="forecast-summary-metric-image forecast-hero-card-icon" aria-hidden="true">
                    <Thermometer size={28} strokeWidth={2} />
                  </div>
                  <p className="forecast-summary-metric-label">{t('forecastAvgMeanTemp')}</p>
                  <p className="forecast-hero-card-value">
                    {renderClimateMetricValue(currentClimateData.avgMeanC, '°C', imperial, t('forecastUnavailable'))}
                  </p>
                  <p className="forecast-hero-card-sublabel">
                    {t('forecastHighLowValues', {
                      high: formatHeroTemperaturePart(currentClimateData.avgHighC, imperial, t('forecastUnavailable')),
                      low: formatHeroTemperaturePart(currentClimateData.avgLowC, imperial, t('forecastUnavailable')),
                    })}
                  </p>
                </article>
                <div className="forecast-support-grid" role="list" aria-label={t('forecastClimateSummaryStats')}>
                  {supportMetrics.map((metric) => (
                    <article key={metric.label} className="forecast-summary-metric" role="listitem">
                      <div className="forecast-summary-metric-image" aria-hidden="true">
                        <metric.Icon size={18} strokeWidth={2} />
                      </div>
                      <p className="forecast-summary-metric-label">{metricKeys[metric.label] ? t(metricKeys[metric.label]!) : metric.label}</p>
                      <p className="forecast-summary-metric-value">
                        {renderClimateMetricValue(
                          metric.value,
                          metric.unit,
                          imperial,
                          t('forecastUnavailable'),
                          (unit) => {
                            if (!unit.endsWith('/day')) return unit;
                            const base = unit.slice(0, -4);
                            return t('forecastUnitPerDay', { unit: base === 'hrs' ? t('forecastHoursShort') : base });
                          },
                        )}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header card-header-inline-mobile">
              <p className="card-title">{t('forecastDailyBreakdown')}</p>
              <DailyBreakdownToggle />
            </div>
            <div className="card-body tool-results">
              <DailyBreakdownSection
                key={`${currentClimateData.location.id}:${currentClimateData.dateFrom}:${currentClimateData.dateTo}`}
                summary={currentClimateData}
                view={dailyBreakdownView}
              />
            </div>
          </div>
        </>
      ) : null}
    </ToolPage>
  );
}
