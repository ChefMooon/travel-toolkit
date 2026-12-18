export interface GeoLocation {
  id: number;
  name: string;
  country: string;
  countryCode: string;
  admin1: string;
  lat: number;
  lng: number;
  timezone: string;
  population: number;
  displayName: string;
}

export type PrecipitationDisplay = 'rain' | 'snow' | null;

export interface DailyClimate {
  date: string;
  tempMeanC: number | null;
  tempMaxC: number | null;
  tempMinC: number | null;
  precipitationMm: number | null;
  rainMm: number | null;
  snowfallCm: number | null;
  precipitationDisplay: PrecipitationDisplay;
  sunshineDurationHrs: number | null;
  daylightDurationHrs: number | null;
  windspeedMaxKmh: number | null;
}

export type DailyClimateMetrics = Omit<DailyClimate, 'date'>;

export interface ClimateSummary {
  location: GeoLocation;
  dateFrom: string;
  dateTo: string;
  avgHighC: number | null;
  avgLowC: number | null;
  avgMeanC: number | null;
  avgPrecipitationMm: number | null;
  avgRainMm: number | null;
  avgSnowfallCm: number | null;
  precipitationDisplay: PrecipitationDisplay;
  avgSunshineDurationHrs: number | null;
  avgDaylightDurationHrs: number | null;
  avgWindspeedMaxKmh: number | null;
  days: DailyClimate[];
  totalDays?: number;
  baselineByMonthDay?: Record<string, DailyClimateMetrics>;
}

export interface ForecastEvent {
  id: string;
  name: string;
  locationKey: string;
  startDate: string;
  endDate: string;
  year: number;
  description: string;
  type: 'festival' | 'holiday' | 'conference' | 'sporting' | 'other';
}