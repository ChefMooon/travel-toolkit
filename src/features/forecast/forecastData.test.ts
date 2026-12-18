import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FORECAST_DAILY_PAGE_SIZE,
  fetchClimateData,
  fetchGeocodingResults,
  getClimateDayPage,
} from './forecastData';
import type { GeoLocation } from './forecastTypes';

const testLocation: GeoLocation = {
  id: 1,
  name: 'Barcelona',
  country: 'Spain',
  countryCode: 'ES',
  admin1: 'Catalonia',
  lat: 41.38,
  lng: 2.17,
  timezone: 'Europe/Madrid',
  population: 1620000,
  displayName: 'Barcelona, Catalonia, Spain',
};

function mockDailyResponse(entries: Array<{ date: string; mean: number; max?: number; min?: number; precip?: number; rain?: number; snow?: number; sunSec?: number; daylightSec?: number; wind?: number }>) {
  return {
    ok: true,
    json: async () => ({
      daily: {
        time: entries.map((e) => e.date),
        temperature_2m_mean: entries.map((e) => e.mean),
        temperature_2m_max: entries.map((e) => e.max ?? e.mean + 5),
        temperature_2m_min: entries.map((e) => e.min ?? e.mean - 5),
        precipitation_sum: entries.map((e) => e.precip ?? 1),
        rain_sum: entries.map((e) => e.rain ?? 1),
        snowfall_sum: entries.map((e) => e.snow ?? 0),
        sunshine_duration: entries.map((e) => e.sunSec ?? 21600),
        daylight_duration: entries.map((e) => e.daylightSec ?? 43200),
        windspeed_10m_max: entries.map((e) => e.wind ?? 15),
      },
    }),
  };
}

function buildLeapYearBaseline(valueForMonthDay: (md: string) => number) {
  const entries: Array<{ date: string; mean: number }> = [];
  const start = Date.UTC(2000, 0, 1);
  const end = Date.UTC(2000, 11, 31);
  for (let ms = start; ms <= end; ms += 86_400_000) {
    const iso = new Date(ms).toISOString().slice(0, 10);
    entries.push({ date: iso, mean: valueForMonthDay(iso.slice(5)) });
  }
  return entries;
}

describe('geocoding language', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('passes the explicit provider language without changing stable location IDs', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [{ id: 123, name: 'Montréal', latitude: 45.5, longitude: -73.5, country: 'Canada', country_code: 'CA' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchGeocodingResults('Montreal', 5, undefined, 'fr');

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('language=fr');
    expect(result[0]).toMatchObject({ id: 123, name: 'Montréal', lat: 45.5, lng: -73.5 });
  });
});

describe('fetchClimateData calendar date integrity', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches the complete 2000-2020 baseline calendar span with no trip dates in the request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockDailyResponse([{ date: '2000-06-15', mean: 22 }]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const summary = await fetchClimateData(testLocation, '2026-06-15', '2026-06-15');

    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toContain('start_date=2000-01-01');
    expect(requestedUrl).toContain('end_date=2020-12-31');
    expect(requestedUrl).toContain('models=EC_Earth3P_HR');
    expect(requestedUrl).not.toContain('2026');
    expect(requestedUrl).not.toContain('06-15');
    expect(summary.totalDays).toBe(1);
    expect(summary.days.map((d) => d.date)).toEqual(['2026-06-15']);
    expect(summary.avgMeanC).toBe(22);
  });

  it('excludes baseline Feb 29 for non-leap Feb 28 through Mar 1', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse([
        { date: '2000-02-28', mean: 10 },
        { date: '2000-02-29', mean: 99 },
        { date: '2000-03-01', mean: 20 },
      ]),
    ));

    const summary = await fetchClimateData(testLocation, '2026-02-28', '2026-03-01');

    expect(summary.totalDays).toBe(2);
    expect(summary.days.map((d) => d.date)).toEqual(['2026-02-28', '2026-03-01']);
    expect(summary.avgMeanC).toBe(15);
  });

  it('includes real leap day Feb 29 for leap-year Feb 28 through Mar 1', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse([
        { date: '2000-02-28', mean: 10 },
        { date: '2000-02-29', mean: 30 },
        { date: '2000-03-01', mean: 20 },
      ]),
    ));

    const summary = await fetchClimateData(testLocation, '2028-02-28', '2028-03-01');

    expect(summary.totalDays).toBe(3);
    expect(summary.days.map((d) => d.date)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(summary.avgMeanC).toBe(20);
  });

  it('preserves full ISO dates in chronological order across a calendar year boundary', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse([
        { date: '2000-12-30', mean: 8 },
        { date: '2000-12-31', mean: 10 },
        { date: '2000-01-01', mean: 12 },
        { date: '2000-01-02', mean: 14 },
      ]),
    ));

    const summary = await fetchClimateData(testLocation, '2026-12-30', '2027-01-02');

    expect(summary.totalDays).toBe(4);
    expect(summary.days.map((d) => d.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(summary.avgMeanC).toBe(11);
  });

  it('handles exact anniversary ranges as 366 inclusive days with bounded paging and repeated-day weighting', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse(buildLeapYearBaseline((md) => (md === '01-01' ? 100 : md === '02-29' ? -100 : 10))),
    ));

    const summary = await fetchClimateData(testLocation, '2026-01-01', '2027-01-01');

    expect(summary.totalDays).toBe(366);
    expect(summary.days).toHaveLength(FORECAST_DAILY_PAGE_SIZE);
    expect(summary.days[0]?.date).toBe('2026-01-01');
    const lastPage = getClimateDayPage(summary, Math.ceil(366 / FORECAST_DAILY_PAGE_SIZE) - 1);
    expect(lastPage[lastPage.length - 1]?.date).toBe('2027-01-01');
    // 2 * 100 + 364 * 10 = 3840 / 366 = 10.4918 -> 10.5
    expect(summary.avgMeanC).toBe(10.5);
  });

  it('weights 13-month summary statistics by requested calendar days and bounds daily rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse(
        buildLeapYearBaseline((md) => {
          if (md === '02-29') return 100;
          return md.startsWith('01-') ? 0 : 20;
        }),
      ),
    ));

    const summary = await fetchClimateData(testLocation, '2026-01-01', '2027-01-31');

    // 2026 has 365 days (no Feb 29) + Jan 2027 has 31 days = 396 days (62 Jan days at 0, 334 non-Jan days at 20)
    expect(summary.totalDays).toBe(396);
    expect(summary.days).toHaveLength(FORECAST_DAILY_PAGE_SIZE);
    expect(summary.days[0]?.date).toBe('2026-01-01');
    expect(summary.days[FORECAST_DAILY_PAGE_SIZE - 1]?.date).toBe('2026-01-31');
    // (62 * 0 + 334 * 20) / 396 = 16.8686 -> 16.9
    expect(summary.avgMeanC).toBe(16.9);

    const pageContainingNextJan1 = getClimateDayPage(summary, Math.floor(365 / FORECAST_DAILY_PAGE_SIZE));
    expect(pageContainingNextJan1.some((d) => d.date === '2027-01-01')).toBe(true);
    const lastPage = getClimateDayPage(summary, Math.ceil(396 / FORECAST_DAILY_PAGE_SIZE) - 1);
    expect(lastPage[lastPage.length - 1]?.date).toBe('2027-01-31');
  });

  it('computes exact leap-day frequency weighting over multi-year and maximum accepted spans without expanding all rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      mockDailyResponse(buildLeapYearBaseline((md) => (md === '02-29' ? 100 : 0))),
    ));

    // 2027 (non-leap) + 2028 (leap) = 731 days, 1 leap day -> 100 / 731 = 0.136 -> 0.1
    const twoYear = await fetchClimateData(testLocation, '2027-01-01', '2028-12-31');
    expect(twoYear.totalDays).toBe(731);
    expect(twoYear.days).toHaveLength(FORECAST_DAILY_PAGE_SIZE);
    expect(twoYear.avgMeanC).toBe(0.1);

    // Accepted max span up to 9999-12-31 stays bounded
    const maxSpan = await fetchClimateData(testLocation, '2026-12-17', '9999-12-31');
    expect(maxSpan.totalDays).toBe(2912093);
    expect(maxSpan.days).toHaveLength(FORECAST_DAILY_PAGE_SIZE);
    expect(maxSpan.days[0]?.date).toBe('2026-12-17');
    const finalPage = getClimateDayPage(maxSpan, Math.ceil(2912093 / FORECAST_DAILY_PAGE_SIZE) - 1);
    expect(finalPage[finalPage.length - 1]?.date).toBe('9999-12-31');
  });
});

describe('fetchClimateData missing readings integrity', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('preserves all-null observations as null without selecting rain or snow', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ['2000-05-01', '2001-05-01'],
          temperature_2m_mean: [null, null],
          temperature_2m_max: [null, null],
          temperature_2m_min: [null, null],
          precipitation_sum: [null, null],
          rain_sum: [null, null],
          snowfall_sum: [null, null],
          sunshine_duration: [null, null],
          daylight_duration: [null, null],
          windspeed_10m_max: [null, null],
        },
      }),
    }));

    const summary = await fetchClimateData(testLocation, '2026-05-01', '2026-05-01');

    expect(summary.avgMeanC).toBeNull();
    expect(summary.avgHighC).toBeNull();
    expect(summary.avgLowC).toBeNull();
    expect(summary.avgPrecipitationMm).toBeNull();
    expect(summary.avgRainMm).toBeNull();
    expect(summary.avgSnowfallCm).toBeNull();
    expect(summary.precipitationDisplay).toBeNull();
    expect(summary.avgSunshineDurationHrs).toBeNull();
    expect(summary.avgDaylightDurationHrs).toBeNull();
    expect(summary.avgWindspeedMaxKmh).toBeNull();
    expect(summary.days).toEqual([
      {
        date: '2026-05-01',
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
      },
    ]);
  });

  it('keeps true zeros and averages summaries over available days only for mixed observations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ['2000-02-28', '2001-02-28', '2000-03-01', '2000-03-02'],
          temperature_2m_mean: [0, null, null, 10],
          temperature_2m_max: [0, null, null, 14],
          temperature_2m_min: [-2, null, null, 6],
          precipitation_sum: [0, null, null, 6],
          rain_sum: [0, null, null, 6],
          snowfall_sum: [0, null, null, 0],
          sunshine_duration: [0, null, null, 36000],
          daylight_duration: [39600, null, null, 43200],
          windspeed_10m_max: [0, null, null, 20],
        },
      }),
    }));

    const threeDay = await fetchClimateData(testLocation, '2026-02-28', '2026-03-02');
    expect(threeDay.days[0]).toMatchObject({
      date: '2026-02-28',
      tempMeanC: 0,
      precipitationMm: 0,
      rainMm: 0,
      snowfallCm: 0,
      precipitationDisplay: 'rain',
      sunshineDurationHrs: 0,
      windspeedMaxKmh: 0,
    });
    expect(threeDay.days[1]).toMatchObject({
      date: '2026-03-01',
      tempMeanC: null,
      precipitationMm: null,
      rainMm: null,
      snowfallCm: null,
      precipitationDisplay: null,
      sunshineDurationHrs: null,
      windspeedMaxKmh: null,
    });
    // Averages over 2 available days (02-28 and 03-02), excluding null 03-01
    expect(threeDay.avgMeanC).toBe(5);
    expect(threeDay.avgHighC).toBe(7);
    expect(threeDay.avgLowC).toBe(2);
    expect(threeDay.avgPrecipitationMm).toBe(3);
    expect(threeDay.avgRainMm).toBe(3);
    expect(threeDay.avgSnowfallCm).toBe(0);
    expect(threeDay.precipitationDisplay).toBe('rain');
    expect(threeDay.avgSunshineDurationHrs).toBe(5);
    expect(threeDay.avgWindspeedMaxKmh).toBe(10);

    // Zero + missing keeps true zero instead of null
    const twoDay = await fetchClimateData(testLocation, '2026-02-28', '2026-03-01');
    expect(twoDay.avgMeanC).toBe(0);
    expect(twoDay.avgPrecipitationMm).toBe(0);
    expect(twoDay.avgSunshineDurationHrs).toBe(0);
    expect(twoDay.precipitationDisplay).toBe('rain');
  });

  it('handles absent metric series and absent baseline leap days without throwing or fabricating zeroes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ['2000-02-28', '2000-03-01'],
          temperature_2m_mean: [10, 20],
          temperature_2m_max: [14, 24],
          temperature_2m_min: [6, 16],
          // precipitation_sum, rain_sum, and sunshine_duration omitted entirely
          snowfall_sum: [0, 4],
          daylight_duration: [39600, 41400],
          windspeed_10m_max: [12, 18],
        },
      }),
    }));

    const summary = await fetchClimateData(testLocation, '2028-02-28', '2028-03-01');

    expect(summary.totalDays).toBe(3);
    expect(summary.days.map((d) => d.date)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    // Absent baseline leap day stays present with null metrics
    expect(summary.days[1]).toEqual({
      date: '2028-02-29',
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
    });
    // Absent series become null, present positive snowfall selects 'snow' while (null, 0) stays null
    expect(summary.days[0]?.precipitationDisplay).toBeNull();
    expect(summary.days[2]?.precipitationDisplay).toBe('snow');
    expect(summary.avgPrecipitationMm).toBeNull();
    expect(summary.avgRainMm).toBeNull();
    expect(summary.avgSunshineDurationHrs).toBeNull();
    expect(summary.avgSnowfallCm).toBe(2);
    expect(summary.precipitationDisplay).toBe('snow');
    expect(summary.avgMeanC).toBe(15);
  });

  it('does not select snow when total precipitation is null and snowfall is zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ['2000-06-01', '2000-06-02'],
          temperature_2m_mean: [15, 16],
          temperature_2m_max: [20, 21],
          temperature_2m_min: [10, 11],
          precipitation_sum: [null, null],
          rain_sum: [null, null],
          snowfall_sum: [0, 4],
          sunshine_duration: [null, null],
          daylight_duration: [43200, 43200],
          windspeed_10m_max: [10, 12],
        },
      }),
    }));

    const zeroSnowOnly = await fetchClimateData(testLocation, '2026-06-01', '2026-06-01');
    expect(zeroSnowOnly.days[0]?.precipitationMm).toBeNull();
    expect(zeroSnowOnly.days[0]?.snowfallCm).toBe(0);
    expect(zeroSnowOnly.days[0]?.precipitationDisplay).toBeNull();
    expect(zeroSnowOnly.precipitationDisplay).toBeNull();

    const positiveSnow = await fetchClimateData(testLocation, '2026-06-02', '2026-06-02');
    expect(positiveSnow.days[0]?.precipitationMm).toBeNull();
    expect(positiveSnow.days[0]?.snowfallCm).toBe(4);
    expect(positiveSnow.days[0]?.precipitationDisplay).toBe('snow');
    expect(positiveSnow.precipitationDisplay).toBe('snow');
  });
});
