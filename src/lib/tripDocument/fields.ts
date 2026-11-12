import type { Couple, NonPayingTraveller, CostEntry, Stop, ExchangeRate, Region } from '@/store/types';

export const TRIP_CONTENT_FIELDS = [
  'tripId', 'tripName', 'globalMarkup', 'couples', 'nonPayingTravellers', 'costs', 'stops',
  'extraCurrencies', 'exchangeRates', 'region', 'targetCurrency', 'tripStartDate', 'tripEndDate',
] as const;

export type TripContentField = (typeof TRIP_CONTENT_FIELDS)[number];

export interface TripContent {
  tripId: string;
  tripName: string;
  globalMarkup: number;
  couples: Couple[];
  nonPayingTravellers: NonPayingTraveller[];
  costs: CostEntry[];
  stops: Stop[];
  extraCurrencies: string[];
  exchangeRates: ExchangeRate[];
  region: Region;
  targetCurrency: string;
  tripStartDate: string;
  tripEndDate: string;
}

export function pickTripContent(source: TripContent): TripContent {
  const result: Partial<TripContent> = {};
  for (const key of TRIP_CONTENT_FIELDS) result[key] = source[key] as never;
  return result as TripContent;
}

