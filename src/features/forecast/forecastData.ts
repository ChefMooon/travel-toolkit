import type { ClimateSummary, DailyClimate, DailyClimateMetrics, GeoLocation, PrecipitationDisplay } from './forecastTypes';
import { activeLocale } from '@/i18n/format';
import { isValidDateOnly } from '@/lib/dateOnly';

export const FORECAST_DAILY_PAGE_SIZE = 31;

const BASELINE_START_DATE = '2000-01-01';
const BASELINE_END_DATE = '2020-12-31';
const DAY_MS = 86_400_000;

const NON_LEAP_MONTH_DAYS: readonly string[] = (() => {
  const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const monthDays: string[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const mm = String(month).padStart(2, '0');
    const maxDay = monthLengths[month - 1]!;
    for (let day = 1; day <= maxDay; day += 1) {
      monthDays.push(`${mm}-${String(day).padStart(2, '0')}`);
    }
  }
  return monthDays;
})();

type GeocodingApiResult = {
  id: number;
  name: string;
  country?: string;
  country_code?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
  population?: number;
};

type GeocodingApiResponse = {
  results?: GeocodingApiResult[];
};

type ClimateDailyResponse = {
  time: string[];
  temperature_2m_mean?: Array<number | null>;
  temperature_2m_max?: Array<number | null>;
  temperature_2m_min?: Array<number | null>;
  precipitation_sum?: Array<number | null>;
  rain_sum?: Array<number | null>;
  snowfall_sum?: Array<number | null>;
  sunshine_duration?: Array<number | null>;
  daylight_duration?: Array<number | null>;
  windspeed_10m_max?: Array<number | null>;
};

type ClimateApiResponse = {
  daily?: ClimateDailyResponse;
};

const EMPTY_DAILY_METRICS: DailyClimateMetrics = {
  tempMeanC: null,
  tempMaxC: null,
  tempMinC: null,
  precipitationMm: null,
  rainMm: null,
  snowfallCm: null,
  precipitationDisplay: null,
  sunshineDurationHrs: null,
  daylightDurationHrs: null,
  windspeedMaxKmh: null,
};

function roundTenth(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function avg(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  const total = values.reduce((sum, value) => sum + value, 0);
  return roundTenth(total / values.length);
}

function weightedAvg(entries: Array<{ value: number | null; weight: number }>): number | null {
  let total = 0;
  let totalWeight = 0;
  for (const { value, weight } of entries) {
    if (value === null || !Number.isFinite(value) || weight <= 0) continue;
    total += value * weight;
    totalWeight += weight;
  }
  if (totalWeight === 0) {
    return null;
  }
  return roundTenth(total / totalWeight);
}

function resolvePrecipitationDisplay(
  precipitationMm: number | null,
  snowfallCm: number | null,
): PrecipitationDisplay {
  if (snowfallCm !== null && snowfallCm > 0 && (precipitationMm === null || precipitationMm === 0)) {
    return 'snow';
  }
  if (precipitationMm !== null) {
    return 'rain';
  }
  return null;
}

function isoToUtcMs(iso: string): number {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
}

function utcMsToIso(ms: number): string {
  const date = new Date(ms);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function leapYearsUpTo(year: number): number {
  if (year <= 0) return 0;
  return Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400);
}

function countLeapYearsInclusive(startYear: number, endYear: number): number {
  if (endYear < startYear) return 0;
  return leapYearsUpTo(endYear) - leapYearsUpTo(startYear - 1);
}

export function countCalendarDaysInclusive(dateFrom: string, dateTo: string): number {
  if (!isValidDateOnly(dateFrom) || !isValidDateOnly(dateTo)) return 0;
  const startMs = isoToUtcMs(dateFrom);
  const endMs = isoToUtcMs(dateTo);
  if (endMs < startMs) return 0;
  return Math.round((endMs - startMs) / DAY_MS) + 1;
}

function countMonthDayFrequencies(dateFrom: string, dateTo: string): Map<string, number> {
  const frequencies = new Map<string, number>();
  if (!isValidDateOnly(dateFrom) || !isValidDateOnly(dateTo)) return frequencies;

  const startMs = isoToUtcMs(dateFrom);
  const endMs = isoToUtcMs(dateTo);
  if (endMs < startMs) return frequencies;

  const add = (monthDay: string, count: number) => {
    if (count <= 0) return;
    frequencies.set(monthDay, (frequencies.get(monthDay) ?? 0) + count);
  };

  const startYear = Number(dateFrom.slice(0, 4));
  const endYear = Number(dateTo.slice(0, 4));

  if (startYear === endYear) {
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      add(utcMsToIso(ms).slice(5), 1);
    }
    return frequencies;
  }

  const endOfStartYearMs = isoToUtcMs(`${String(startYear).padStart(4, '0')}-12-31`);
  for (let ms = startMs; ms <= endOfStartYearMs; ms += DAY_MS) {
    add(utcMsToIso(ms).slice(5), 1);
  }

  const fullYears = endYear - startYear - 1;
  if (fullYears > 0) {
    for (const monthDay of NON_LEAP_MONTH_DAYS) {
      add(monthDay, fullYears);
    }
    const leapDays = countLeapYearsInclusive(startYear + 1, endYear - 1);
    if (leapDays > 0) {
      add('02-29', leapDays);
    }
  }

  const startOfEndYearMs = isoToUtcMs(`${String(endYear).padStart(4, '0')}-01-01`);
  for (let ms = startOfEndYearMs; ms <= endMs; ms += DAY_MS) {
    add(utcMsToIso(ms).slice(5), 1);
  }

  return frequencies;
}

function buildDayPageFromBaseline(
  dateFrom: string,
  totalDays: number,
  baselineByMonthDay: Record<string, DailyClimateMetrics>,
  pageIndex: number,
  pageSize: number,
): DailyClimate[] {
  if (totalDays <= 0 || pageIndex < 0 || pageSize <= 0 || !isValidDateOnly(dateFrom)) {
    return [];
  }
  const startOffset = pageIndex * pageSize;
  if (startOffset >= totalDays) {
    return [];
  }

  const startMs = isoToUtcMs(dateFrom) + startOffset * DAY_MS;
  const count = Math.min(pageSize, totalDays - startOffset);
  const page: DailyClimate[] = [];

  for (let i = 0; i < count; i += 1) {
    const iso = utcMsToIso(startMs + i * DAY_MS);
    const metrics = baselineByMonthDay[iso.slice(5)] ?? EMPTY_DAILY_METRICS;
    page.push({ date: iso, ...metrics });
  }

  return page;
}

export function getClimateTotalDays(summary: ClimateSummary): number {
  return summary.totalDays ?? summary.days.length;
}

export function getClimateDayPage(
  summary: ClimateSummary,
  pageIndex: number,
  pageSize = FORECAST_DAILY_PAGE_SIZE,
): DailyClimate[] {
  if (pageIndex < 0 || pageSize <= 0) {
    return [];
  }

  const totalDays = getClimateTotalDays(summary);
  const startOffset = pageIndex * pageSize;
  if (totalDays <= 0 || startOffset >= totalDays) {
    return [];
  }

  if (!summary.baselineByMonthDay) {
    return summary.days.slice(startOffset, startOffset + pageSize);
  }

  if (pageIndex === 0 && pageSize === FORECAST_DAILY_PAGE_SIZE && summary.days.length > 0 && summary.days.length <= pageSize) {
    return summary.days;
  }

  return buildDayPageFromBaseline(summary.dateFrom, totalDays, summary.baselineByMonthDay, pageIndex, pageSize);
}

export async function fetchGeocodingResults(
  query: string,
  count = 5,
  signal?: AbortSignal,
  language = 'en',
): Promise<GeoLocation[]> {
  if (!query.trim()) {
    return [];
  }

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=${count}&language=${encodeURIComponent(language)}&format=json`;
  const res = await fetch(url, { signal });

  if (!res.ok) {
    throw new Error(`Geocoding API error: ${res.status}`);
  }

  const data = (await res.json()) as GeocodingApiResponse;

  if (!data.results?.length) {
    return [];
  }

  const mapped = data.results.map((result): GeoLocation => ({
    id: result.id,
    name: result.name,
    country: result.country ?? '',
    countryCode: result.country_code ?? '',
    admin1: result.admin1 ?? '',
    lat: result.latitude,
    lng: result.longitude,
    timezone: result.timezone ?? 'UTC',
    population: result.population ?? 0,
    displayName: [result.name, result.admin1, result.country].filter(Boolean).join(', '),
  }));

  return mapped.sort((a, b) => b.population - a.population);
}

export async function fetchClimateData(
  location: GeoLocation,
  dateFrom: string,
  dateTo: string,
  signal?: AbortSignal,
): Promise<ClimateSummary> {
  const variables = [
    'temperature_2m_mean',
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
    'rain_sum',
    'snowfall_sum',
    'sunshine_duration',
    'daylight_duration',
    'windspeed_10m_max',
  ].join(',');

  const url = [
    'https://climate-api.open-meteo.com/v1/climate',
    `?latitude=${location.lat}`,
    `&longitude=${location.lng}`,
    `&start_date=${BASELINE_START_DATE}`,
    `&end_date=${BASELINE_END_DATE}`,
    '&models=EC_Earth3P_HR',
    `&daily=${variables}`,
  ].join('');

  const res = await fetch(url, { signal });

  if (!res.ok) {
    throw new Error(`Climate API error: ${res.status}`);
  }

  const data = (await res.json()) as ClimateApiResponse;
  const daily = data.daily;

  if (!daily?.time?.length) {
    throw new Error('Climate API returned no daily data.');
  }

  type DayAccumulator = {
    means: number[];
    maxes: number[];
    mins: number[];
    precip: number[];
    rain: number[];
    snow: number[];
    sunshine: number[];
    daylight: number[];
    wind: number[];
  };

  const grouped: Record<string, DayAccumulator> = {};

  daily.time.forEach((dateStr, index) => {
    const monthDay = dateStr.slice(5);

    if (!grouped[monthDay]) {
      grouped[monthDay] = {
        means: [],
        maxes: [],
        mins: [],
        precip: [],
        rain: [],
        snow: [],
        sunshine: [],
        daylight: [],
        wind: [],
      };
    }

    const entry = grouped[monthDay];
    const pushIfFinite = (collection: number[], value: number | null | undefined) => {
      if (typeof value === 'number' && Number.isFinite(value)) {
        collection.push(value);
      }
    };

    pushIfFinite(entry.means, daily.temperature_2m_mean?.[index]);
    pushIfFinite(entry.maxes, daily.temperature_2m_max?.[index]);
    pushIfFinite(entry.mins, daily.temperature_2m_min?.[index]);
    pushIfFinite(entry.precip, daily.precipitation_sum?.[index]);
    pushIfFinite(entry.rain, daily.rain_sum?.[index]);
    pushIfFinite(entry.snow, daily.snowfall_sum?.[index]);
    const sunshineSec = daily.sunshine_duration?.[index];
    pushIfFinite(
      entry.sunshine,
      typeof sunshineSec === 'number' && Number.isFinite(sunshineSec) ? sunshineSec / 3600 : null,
    );
    const daylightSec = daily.daylight_duration?.[index];
    pushIfFinite(
      entry.daylight,
      typeof daylightSec === 'number' && Number.isFinite(daylightSec) ? daylightSec / 3600 : null,
    );
    pushIfFinite(entry.wind, daily.windspeed_10m_max?.[index]);
  });

  const baselineByMonthDay: Record<string, DailyClimateMetrics> = {};
  for (const [monthDay, entry] of Object.entries(grouped)) {
    const precipitationMm = avg(entry.precip);
    const snowfallCm = avg(entry.snow);
    baselineByMonthDay[monthDay] = {
      tempMeanC: avg(entry.means),
      tempMaxC: avg(entry.maxes),
      tempMinC: avg(entry.mins),
      precipitationMm,
      rainMm: avg(entry.rain),
      snowfallCm,
      precipitationDisplay: resolvePrecipitationDisplay(precipitationMm, snowfallCm),
      sunshineDurationHrs: avg(entry.sunshine),
      daylightDurationHrs: avg(entry.daylight),
      windspeedMaxKmh: avg(entry.wind),
    };
  }

  const totalDays = countCalendarDaysInclusive(dateFrom, dateTo);
  const frequencies = countMonthDayFrequencies(dateFrom, dateTo);
  const weightedDays: Array<{ metrics: DailyClimateMetrics; weight: number }> = [];
  for (const [monthDay, weight] of frequencies) {
    const metrics = baselineByMonthDay[monthDay];
    if (!metrics) continue;
    weightedDays.push({ metrics, weight });
  }

  const days = buildDayPageFromBaseline(dateFrom, totalDays, baselineByMonthDay, 0, FORECAST_DAILY_PAGE_SIZE);
  const avgPrecipitationMm = weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.precipitationMm, weight })));
  const avgSnowfallCm = weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.snowfallCm, weight })));

  return {
    location,
    dateFrom,
    dateTo,
    avgHighC: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.tempMaxC, weight }))),
    avgLowC: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.tempMinC, weight }))),
    avgMeanC: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.tempMeanC, weight }))),
    avgPrecipitationMm,
    avgRainMm: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.rainMm, weight }))),
    avgSnowfallCm,
    precipitationDisplay: resolvePrecipitationDisplay(avgPrecipitationMm, avgSnowfallCm),
    avgSunshineDurationHrs: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.sunshineDurationHrs, weight }))),
    avgDaylightDurationHrs: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.daylightDurationHrs, weight }))),
    avgWindspeedMaxKmh: weightedAvg(weightedDays.map(({ metrics, weight }) => ({ value: metrics.windspeedMaxKmh, weight }))),
    days,
    totalDays,
    baselineByMonthDay,
  };
}

export function getLocalTimeAtDestination(timezone: string, hour12 = true): string {
  return new Intl.DateTimeFormat(activeLocale(), {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12,
    weekday: 'short',
  }).format(new Date());
}
