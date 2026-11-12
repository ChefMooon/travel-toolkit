import type { TripSnapshot } from './types';
import { storageKey } from './persist/keys';

const trip: TripSnapshot = {
  tripId: '123456', tripName: 'Spring in Europe', globalMarkup: 40,
  couples: [
    { id: 'c1', name: 'Rivera family', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
    { id: 'c2', name: 'Okafor pair', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
  ],
  nonPayingTravellers: [{ id: 'n1', label: 'Sam', coupleId: 'c1' }],
  costs: [
    { id: 'k1', name: 'Hotel', currency: 'EUR', value: 400, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0, type: 'accommodation', location: { kind: 'stop', stopId: 's1' } },
    { id: 'k2', name: 'Train', currency: 'EUR', value: 90, markupOverride: 10, splitType: 'subset', assignedCoupleIds: ['c1'], sortOrder: 1, type: 'trains', location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } },
    { id: 'k3', name: 'Souvenir', currency: 'JPY', value: 3000, markupOverride: null, splitType: 'individual', assignedCoupleIds: ['c2'], sortOrder: 2, type: null, date: '2027-05-03' },
  ],
  stops: [
    { id: 's1', label: 'Paris', code: 'CDG', arriveDate: '2027-05-01', departDate: '2027-05-04' },
    { id: 's2', label: 'Rome', code: 'FCO', arriveDate: '2027-05-04', departDate: '2027-05-08' },
  ],
  extraCurrencies: ['JPY', 'THB'],
  exchangeRates: [
    { currency: 'EUR', rateToUSD: 1.1, isOverridden: false },
    { currency: 'JPY', rateToUSD: 0.0065, isOverridden: true },
    { currency: 'THB', rateToUSD: 0.028, isOverridden: false },
  ],
  region: 'Europe', targetCurrency: 'EUR', tripStartDate: '2027-05-01', tripEndDate: '2027-05-08',
};

const slot0Data: TripSnapshot = { ...trip, tripName: 'Spring in Europe (saved)', costs: [trip.costs[0]!] };
const slot1Data: TripSnapshot = {
  tripId: '654321', tripName: 'Autumn in Asia', globalMarkup: 66,
  couples: [{ id: 'c3', name: 'Chen', colorIndex: 3, iconIndex: 3, sortOrder: 0 }],
  nonPayingTravellers: [], costs: [], stops: [], exchangeRates: [], region: 'Asia', targetCurrency: 'JPY', tripStartDate: '', tripEndDate: '',
};
interface V160PersistedSlot {
  slotIndex: number;
  schemaVersion: number;
  label: string;
  tripId: string;
  tripName: string;
  savedAt: string;
  coupleCount: number;
  costCount: number;
  targetCurrency: string;
  data: TripSnapshot;
}
const slot = (slotIndex: number, label: string, data: TripSnapshot): V160PersistedSlot => ({
  slotIndex, schemaVersion: 1, label, tripId: data.tripId, tripName: data.tripName,
  savedAt: '2026-11-01T10:00:00.000Z', coupleCount: data.couples.length, costCount: data.costs.length,
  targetCurrency: data.targetCurrency, data,
});

export const FIXTURE_KEYS = {
  trip: storageKey('trip'), saveSlots: storageKey('saveSlots'), settings: storageKey('settings'),
  timezone: storageKey('timezone'), currency: storageKey('currency'), forecast: storageKey('forecast'),
  disclosure: storageKey('disclosure'), consent: storageKey('consent'),
} as const;
export const V160_VERSIONS = { trip: 0, saveSlots: 1, settings: 0, timezone: 0, currency: 0, forecast: 0, disclosure: 1, consent: 0 } as const;
export const V160_TRIP = trip;
export const V160_SLOTS: { slots: Array<V160PersistedSlot | null>; labels: string[] } = { slots: [slot(0, 'Slot 1', slot0Data), slot(1, 'Weekend', slot1Data), null], labels: ['Slot 1', 'Weekend', 'Slot 3'] };
export const V160_SETTINGS = { themePreference: 'dark', exportSchema: 'single-sheet', exportFilenamePreset: 'tripName', exportIncludeDate: false, importExchangeRateMode: 'keep-imported', measurementSystem: 'imperial', clockFormat: '24h', preferredCurrency: 'EUR', preferredRegion: 'Europe', language: 'fr-CA' };
export const V160_TIMEZONE = { localTz: 'America/Toronto', trackedZones: [
  { id: 'z1', tz: 'Europe/Paris', label: 'Paris', order: 0, displayMode: 'digital', detailLevel: 'detailed', showUTC: true, showDate: true, showSeconds: false },
  { id: 'z2', tz: 'Asia/Tokyo', label: 'Tokyo', order: 1, displayMode: 'analog', detailLevel: 'compact', showUTC: false, showDate: false, showSeconds: true },
] };
export const V160_CURRENCY = { region: 'Asia', amount: '250', baseCurrency: 'EUR', targetCurrency: 'JPY' };
export const V160_FORECAST = { dailyBreakdownView: 'single-day' };
export const V160_CONSENT = { consentChoice: 'accepted', analyticsConsent: true };
export const V160_DISCLOSURE = { open: { route: true } };

export const LEGACY_TRIP_WITH_THEME = { ...trip, theme: 'dark', stops: undefined, extraCurrencies: undefined, tripStartDate: undefined, tripEndDate: undefined };
delete (LEGACY_TRIP_WITH_THEME as Record<string, unknown>).stops;
delete (LEGACY_TRIP_WITH_THEME as Record<string, unknown>).extraCurrencies;
delete (LEGACY_TRIP_WITH_THEME as Record<string, unknown>).tripStartDate;
delete (LEGACY_TRIP_WITH_THEME as Record<string, unknown>).tripEndDate;
function legacySlotWithoutSchemaVersion(value: V160PersistedSlot, data = value.data): Omit<V160PersistedSlot, 'schemaVersion'> {
  return {
    slotIndex: value.slotIndex,
    label: value.label,
    tripId: value.tripId,
    tripName: value.tripName,
    savedAt: value.savedAt,
    coupleCount: value.coupleCount,
    costCount: value.costCount,
    targetCurrency: value.targetCurrency,
    data,
  };
}
export const LEGACY_SLOTS_NO_LABELS = {
  slots: [
    legacySlotWithoutSchemaVersion(V160_SLOTS.slots[0]!, { ...slot0Data, theme: 'dark' } as TripSnapshot),
    legacySlotWithoutSchemaVersion(V160_SLOTS.slots[1]!),
  ],
};
export const LEGACY_SETTINGS_LANGUAGE_ONLY = { language: 'fr-CA' };
export const LEGACY_TRIP_THEME_ONLY = { ...trip, theme: 'dark' };
export const CORRUPT_TRIP_COUPLES_STRING = { ...trip, couples: 'x' };
export const CORRUPT_TRIP_RATES = { ...trip, exchangeRates: [{ currency: 5, rateToUSD: 'a' }, null, { currency: 'EUR', rateToUSD: 1.1 }] };
export const CORRUPT_TRIP_COSTS = { ...trip, costs: [null, 7, { id: 'c1', value: '12', assignedCoupleIds: 'x' }] };
export const CORRUPT_SLOTS = {
  slots: [
    { ...V160_SLOTS.slots[0]!, schemaVersion: 99 },
    { slotIndex: 1 },
    V160_SLOTS.slots[0],
    { ...V160_SLOTS.slots[1]!, slotIndex: 3 },
  ],
  labels: ['Slot 1', 'Slot 2', 'Slot 3'],
};
export const CORRUPT_RAW = '{broken';
export const CORRUPT_TRIP_ENVELOPE_99 = { state: trip, version: 99 };
