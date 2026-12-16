import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTripStore } from './tripStore';
import { useSaveSlotStore, getTripSaveStatus, normalizePersistedSaveSlotState } from './saveSlotStore';
import { useSettingsStore } from './settingsStore';
import { useTimezoneStore } from './timezoneStore';
import { useCurrencyStore } from './currencyStore';
import { useForecastStore } from './forecastStore';
import { useConsentStore } from './consentStore';
import { useDisclosureStore } from './disclosureStore';
import { FIXTURE_KEYS, V160_CONSENT, V160_CURRENCY, V160_DISCLOSURE, V160_FORECAST, V160_SETTINGS, V160_SLOTS, V160_TIMEZONE, V160_TRIP, V160_VERSIONS, LEGACY_SETTINGS_LANGUAGE_ONLY, LEGACY_SLOTS_NO_LABELS, LEGACY_TRIP_THEME_ONLY, LEGACY_TRIP_WITH_THEME, CORRUPT_RAW, CORRUPT_SLOTS, CORRUPT_TRIP_ENVELOPE_99 } from './persistedFixtures';
import { seedPersisted } from './persistTestHelpers';
import { clearDataIssueLog, getDataIssueLog } from '@/lib/dataIssues';
import { CORRUPT_TRIP_COUPLES_STRING, CORRUPT_TRIP_RATES, CORRUPT_TRIP_COSTS } from './persistedFixtures';
import { resetVersionedStorageSession, storageKey, whenStoresHydrated } from './persist';
import { resetCoordinatedStoreSessions } from './persist/createPersistedStore';
import { withoutPersistWrite } from './persist/versionedStorage';
import { getPersistDurabilitySnapshot, isPersistDurabilityUnsafe } from './persist/durability';

const stores = [useTripStore, useSaveSlotStore, useSettingsStore, useTimezoneStore, useCurrencyStore, useForecastStore, useConsentStore, useDisclosureStore] as const;
const fixtures = [V160_TRIP, V160_SLOTS, V160_SETTINGS, V160_TIMEZONE, V160_CURRENCY, V160_FORECAST, V160_CONSENT, V160_DISCLOSURE] as const;
const ids = ['trip', 'saveSlots', 'settings', 'timezone', 'currency', 'forecast', 'consent', 'disclosure'] as const;
const nativeSetItem = Storage.prototype.setItem;

beforeEach(async () => {
  vi.restoreAllMocks();
  await whenStoresHydrated();
  localStorage.clear();
  resetVersionedStorageSession();
  resetCoordinatedStoreSessions();
  clearDataIssueLog();
  await useTripStore.persist.rehydrate();
  await useSaveSlotStore.persist.rehydrate();
  useTripStore.getState().resetTrip();
  useTripStore.getState().markClean();
  const emptySlots = { slots: [null, null, null] as [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
  withoutPersistWrite(storageKey('saveSlots'), { state: emptySlots, version: 2 }, () => useSaveSlotStore.setState(emptySlots));
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useTimezoneStore.setState(useTimezoneStore.getInitialState(), true);
  useCurrencyStore.setState(useCurrencyStore.getInitialState(), true);
  useForecastStore.setState(useForecastStore.getInitialState(), true);
  useConsentStore.setState(useConsentStore.getInitialState(), true);
  useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
  await vi.waitFor(() => expect(getPersistDurabilitySnapshot()).toBe('0:0'));
  localStorage.clear();
  resetVersionedStorageSession();
  resetCoordinatedStoreSessions();
});
afterEach(() => {
  resetVersionedStorageSession();
  resetCoordinatedStoreSessions();
  localStorage.clear();
});

describe('v1.6.0 persisted data characterization', () => {
  it.each(ids)('%s loads its v1.6.0 persisted fields unchanged', async (id) => {
    const index = ids.indexOf(id);
    const store = stores[index]!;
    seedPersisted(FIXTURE_KEYS[id], fixtures[index], V160_VERSIONS[id]);
    await store.persist.rehydrate();
    if (id === 'trip') {
      const { meta: _meta, ...content } = useTripStore.getState().getSnapshot();
      expect(content).toEqual(V160_TRIP);
    }
    else if (id === 'saveSlots') {
      const { slots, labels } = useSaveSlotStore.getState();
      expect(labels).toEqual(V160_SLOTS.labels);
      expect(slots[0]).toMatchObject({ id: expect.any(String), origin: 'local', sortOrder: 0, schemaVersion: 2, data: { ...V160_SLOTS.slots[0]!.data, meta: expect.objectContaining({ updatedAt: V160_SLOTS.slots[0]!.savedAt }) } });
      expect(slots[0]?.id).not.toBe('');
      expect(slots[1]).toMatchObject({ id: expect.any(String), origin: 'local', sortOrder: 1, schemaVersion: 2, data: { ...V160_SLOTS.slots[1]!.data, meta: expect.objectContaining({ updatedAt: V160_SLOTS.slots[1]!.savedAt }) } });
      expect(slots[1]?.id).not.toBe('');
      expect(slots[2]).toBeNull();
    }
    else expect(store.getState()).toMatchObject(fixtures[index]!);
  });

  it('working trip reports unsaved-changes at slot 0', () => {
    expect(getTripSaveStatus(V160_SLOTS.slots as unknown as Array<import('./types').SaveSlot | null>, V160_TRIP, false)).toEqual({ type: 'unsaved-changes', slotIndex: 0 });
  });

  it('legacy trip strips theme and supplies the historical structure defaults', async () => {
    seedPersisted(FIXTURE_KEYS.trip, LEGACY_TRIP_WITH_THEME, 0);
    await useTripStore.persist.rehydrate();
    const snapshot = useTripStore.getState().getSnapshot();
    expect(snapshot).not.toHaveProperty('theme');
    expect(snapshot).toMatchObject({ stops: [], extraCurrencies: [], tripStartDate: '', tripEndDate: '' });
    expect(snapshot).toMatchObject({ ...V160_TRIP, costs: V160_TRIP.costs.map(({ location: _location, ...cost }) => cost), stops: [], extraCurrencies: [], tripStartDate: '', tripEndDate: '' });
  });

  it('legacy slots get default labels, schema version 2 and theme-free data', () => {
    const normalized = normalizePersistedSaveSlotState(LEGACY_SLOTS_NO_LABELS as unknown as Parameters<typeof normalizePersistedSaveSlotState>[0]);
    expect(normalized.labels).toEqual(['Slot 1', 'Slot 2', 'Slot 3']);
    expect(normalized.slots[0]).toMatchObject({ schemaVersion: 2, label: 'Slot 1' });
    expect(normalized.slots[0]?.data).not.toHaveProperty('theme');
  });

  it('legacy settings keep language and use defaults for other fields', async () => {
    seedPersisted(FIXTURE_KEYS.settings, LEGACY_SETTINGS_LANGUAGE_ONLY, 0);
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().language).toBe('fr-CA');
    expect(useSettingsStore.getState()).toMatchObject({ themePreference: 'light', exportSchema: 'three-sheet', exportFilenamePreset: 'tripId', exportIncludeDate: true, importExchangeRateMode: 'hybrid', measurementSystem: 'metric', clockFormat: '12h', preferredCurrency: 'USD', preferredRegion: null });
  });

  it('legacy trip theme is adopted when the settings key is absent', async () => {
    seedPersisted(FIXTURE_KEYS.trip, LEGACY_TRIP_THEME_ONLY, 0);
    localStorage.removeItem(FIXTURE_KEYS.settings);
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().themePreference).toBe('dark');
  });

  it('unparseable values for all eight keys do not throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (let index = 0; index < stores.length; index++) {
      localStorage.setItem(FIXTURE_KEYS[ids[index]!], CORRUPT_RAW);
      await expect(stores[index]!.persist.rehydrate()).resolves.toBeUndefined();
    }
  });

  it('slot data JSON is pinned', () => {
    const normalized = normalizePersistedSaveSlotState(V160_SLOTS);
    expect(JSON.stringify(normalized.slots[0]?.data)).toBe('{"tripId":"123456","tripName":"Spring in Europe (saved)","globalMarkup":40,"couples":[{"id":"c1","name":"Rivera family","colorIndex":1,"iconIndex":1,"sortOrder":0},{"id":"c2","name":"Okafor pair","colorIndex":2,"iconIndex":2,"sortOrder":1}],"nonPayingTravellers":[{"id":"n1","label":"Sam","coupleId":"c1"}],"costs":[{"id":"k1","name":"Hotel","currency":"EUR","value":400,"markupOverride":null,"splitType":"shared","assignedCoupleIds":[],"sortOrder":0,"type":"accommodation","location":{"kind":"stop","stopId":"s1"}}],"exchangeRates":[{"currency":"EUR","rateToUSD":1.1,"isOverridden":false},{"currency":"JPY","rateToUSD":0.0065,"isOverridden":true},{"currency":"THB","rateToUSD":0.028,"isOverridden":false}],"region":"Europe","targetCurrency":"EUR","tripStartDate":"2027-05-01","tripEndDate":"2027-05-08","stops":[{"id":"s1","label":"Paris","code":"CDG","arriveDate":"2027-05-01","departDate":"2027-05-04"},{"id":"s2","label":"Rome","code":"FCO","arriveDate":"2027-05-04","departDate":"2027-05-08"}],"extraCurrencies":["JPY","THB"]}');
  });
  it('trip: couples stored as a string load without throwing', async () => {
    seedPersisted(FIXTURE_KEYS.trip, CORRUPT_TRIP_COUPLES_STRING, V160_VERSIONS.trip);
    await expect(useTripStore.persist.rehydrate()).resolves.toBeUndefined();
    expect(useTripStore.getState().couples).toEqual([]);
    expect(useTripStore.getState().tripName).toBe(V160_TRIP.tripName);
    expect(getDataIssueLog()).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'store:trip', code: 'field-invalid', path: 'couples' })]));
  });

  it('trip: malformed exchange rate entries are dropped individually', async () => {
    seedPersisted(FIXTURE_KEYS.trip, CORRUPT_TRIP_RATES, V160_VERSIONS.trip);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().exchangeRates).toEqual([{ currency: 'EUR', rateToUSD: 1.1 }]);
    expect(getDataIssueLog().filter((issue) => issue.source === 'store:trip' && issue.code === 'entry-dropped')).toHaveLength(2);
  });

  it('trip: malformed costs keep their repairable entries', async () => {
    seedPersisted(FIXTURE_KEYS.trip, CORRUPT_TRIP_COSTS, V160_VERSIONS.trip);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().costs).toHaveLength(1);
    expect(useTripStore.getState().costs[0]).toMatchObject({ id: 'c1', value: 12, assignedCoupleIds: [] });
  });
  it('trip: a stale writer that removes meta re-migrates without losing content', async () => {
    const stale = { ...V160_TRIP } as Record<string, unknown>;
    delete stale.meta;
    seedPersisted(FIXTURE_KEYS.trip, stale, V160_VERSIONS.trip);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().meta.uuid).toMatch(/[0-9a-f-]{36}/i);
    expect(useTripStore.getState().getSnapshot()).toMatchObject(V160_TRIP);
  });
  it('trip: second rehydrate after migration yields the same uuid without writing', async () => {
    seedPersisted(FIXTURE_KEYS.trip, LEGACY_TRIP_WITH_THEME, 0);
    await useTripStore.persist.rehydrate();
    const uuid = useTripStore.getState().meta.uuid;
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().meta.uuid).toBe(uuid);
    expect(setItem).not.toHaveBeenCalled();
  });
  it('trip: newer document schema is quarantined and blocks later writes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = FIXTURE_KEYS.trip;
    const raw = JSON.stringify({ state: { ...V160_TRIP, meta: { uuid: '22222222-2222-4222-8222-222222222222', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 99, forkedFrom: null } }, version: 0 });
    localStorage.setItem(key, raw);
    await useTripStore.persist.rehydrate();
    expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(`travel-toolkit-quarantine:${key}`)).not.toBeNull();
    useTripStore.getState().setTripName('Blocked write');
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it('trip: write failure during migration loads in memory and leaves old raw value', async () => {
    const key = FIXTURE_KEYS.trip;
    const raw = JSON.stringify({ state: LEGACY_TRIP_WITH_THEME, version: 0 });
    localStorage.setItem(key, raw);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name: string, value: string) {
      if (name === key) throw new Error('storage full');
      return nativeSetItem.call(this, name, value);
    });
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().tripName).toBe(LEGACY_TRIP_WITH_THEME.tripName);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(isPersistDurabilityUnsafe(['trip'])).toBe(true);
    setItem.mockRestore();
  });
  it('trip: a newer envelope is left untouched and later writes are blocked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = FIXTURE_KEYS.trip;
    const raw = JSON.stringify(CORRUPT_TRIP_ENVELOPE_99);
    localStorage.setItem(key, raw);
    await useTripStore.persist.rehydrate();
    expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(`travel-toolkit-quarantine:${key}`)).not.toBeNull();
    useTripStore.getState().setTripName('X');
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it('trip: an unparseable value is quarantined and defaults load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = FIXTURE_KEYS.trip;
    localStorage.setItem(key, CORRUPT_RAW);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().tripName).toBe('My Trip');
    expect(localStorage.getItem(`travel-toolkit-quarantine:${key}`)).not.toBeNull();
  });
  it('saveSlots: a slot with schema 99 stays in place and in storage', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, CORRUPT_SLOTS, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().slots[0]?.schemaVersion).toBe(99);
    expect((await useSaveSlotStore.getState().saveToSlot(2, { ...V160_TRIP, tripId: '888888' })).ok).toBe(true);
    const stored = JSON.parse(localStorage.getItem(FIXTURE_KEYS.saveSlots) ?? 'null') as { state: { slots: Array<{ schemaVersion?: number } | null> } };
    expect(stored.state.slots[0]?.schemaVersion).toBe(99);
  });
  it('saveSlots: an invalid slot is quarantined', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, CORRUPT_SLOTS, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.saveSlots}`) ?? 'null') as { entries: { reason: string }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'invalid-slot' })]));
    expect(localStorage.getItem(`travel-toolkit-backup-v1.6:${FIXTURE_KEYS.saveSlots}`)).not.toBeNull();
  });
  it('saveSlots: a slot beyond the slot limit is quarantined', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, CORRUPT_SLOTS, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.saveSlots}`) ?? 'null') as { entries: { reason: string }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'slot-overflow' })]));
  });
  it('saveSlots: an unparseable value is quarantined and defaults load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = FIXTURE_KEYS.saveSlots;
    localStorage.setItem(key, CORRUPT_RAW);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().slots).toEqual([null, null, null]);
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${key}`) ?? 'null') as { entries: { raw: unknown }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ raw: CORRUPT_RAW })]));
    expect(localStorage.getItem(key)).toBe(CORRUPT_RAW);
  });
  it('settings: an unparseable value is quarantined and defaults load', async () => {
    const key = FIXTURE_KEYS.settings;
    const raw = '{broken';
    localStorage.setItem(key, raw);
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState()).toEqual(useSettingsStore.getInitialState());
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${key}`) ?? 'null') as { entries: { raw: unknown }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ raw })]));
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it('timezone: an unparseable value is quarantined and defaults load', async () => {
    const key = FIXTURE_KEYS.timezone;
    const raw = '{broken';
    localStorage.setItem(key, raw);
    await useTimezoneStore.persist.rehydrate();
    expect(useTimezoneStore.getState()).toEqual(useTimezoneStore.getInitialState());
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${key}`) ?? 'null') as { entries: { raw: unknown }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ raw })]));
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it.each(['currency', 'forecast', 'consent', 'disclosure'] as const)('%s: an unparseable value is quarantined and defaults load', async (id) => {
    const key = FIXTURE_KEYS[id];
    const store = stores[ids.indexOf(id)]!;
    const raw = '{broken';
    localStorage.setItem(key, raw);
    await store.persist.rehydrate();
    expect(store.getState()).toEqual(store.getInitialState());
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${key}`) ?? 'null') as { entries: { raw: unknown }[] } | null;
    expect(quarantine?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ raw })]));
    expect(localStorage.getItem(key)).toBe(raw);
  });
});
