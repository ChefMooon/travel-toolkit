import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConsentStore } from './consentStore';
import { useCurrencyStore } from './currencyStore';
import { useDisclosureStore } from './disclosureStore';
import { useForecastStore } from './forecastStore';
import { FIXTURE_KEYS, V160_CONSENT, V160_CURRENCY, V160_DISCLOSURE, V160_FORECAST, V160_SETTINGS, V160_SLOTS, V160_TIMEZONE, V160_TRIP, V160_VERSIONS } from './persistedFixtures';
import { seedPersisted } from './persistTestHelpers';
import { backupKey } from './persist/keys';
import { resetVersionedStorageSession } from './persist';
import { useSaveSlotStore } from './saveSlotStore';
import { useSettingsStore } from './settingsStore';
import { useTimezoneStore } from './timezoneStore';
import { useTripStore } from './tripStore';

const stores = [
  useTripStore,
  useSaveSlotStore,
  useSettingsStore,
  useTimezoneStore,
  useCurrencyStore,
  useForecastStore,
  useDisclosureStore,
  useConsentStore,
] as const;

beforeEach(() => {
  localStorage.clear();
  resetVersionedStorageSession();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetVersionedStorageSession();
  localStorage.clear();
  useTripStore.getState().resetTrip();
  useTripStore.getState().markClean();
  useSaveSlotStore.setState({ slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useTimezoneStore.setState(useTimezoneStore.getInitialState(), true);
  useCurrencyStore.setState(useCurrencyStore.getInitialState(), true);
  useForecastStore.setState(useForecastStore.getInitialState(), true);
  useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
  useConsentStore.setState(useConsentStore.getInitialState(), true);
  localStorage.clear();
});

describe('sync readiness acceptance', () => {
  it('migrates all eight v1.6.0 stores once and remains stable on rehydrate', async () => {
    seedPersisted(FIXTURE_KEYS.trip, V160_TRIP, V160_VERSIONS.trip);
    seedPersisted(FIXTURE_KEYS.saveSlots, V160_SLOTS, V160_VERSIONS.saveSlots);
    seedPersisted(FIXTURE_KEYS.settings, V160_SETTINGS, V160_VERSIONS.settings);
    seedPersisted(FIXTURE_KEYS.timezone, V160_TIMEZONE, V160_VERSIONS.timezone);
    seedPersisted(FIXTURE_KEYS.currency, V160_CURRENCY, V160_VERSIONS.currency);
    seedPersisted(FIXTURE_KEYS.forecast, V160_FORECAST, V160_VERSIONS.forecast);
    seedPersisted(FIXTURE_KEYS.disclosure, V160_DISCLOSURE, V160_VERSIONS.disclosure);
    seedPersisted(FIXTURE_KEYS.consent, V160_CONSENT, V160_VERSIONS.consent);

    // Trip first provides the shared legacy identity to the matching first slot.
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    await useSettingsStore.persist.rehydrate();
    await useTimezoneStore.persist.rehydrate();
    await useCurrencyStore.persist.rehydrate();
    await useForecastStore.persist.rehydrate();
    await useDisclosureStore.persist.rehydrate();
    await useConsentStore.persist.rehydrate();

    const tripContent = { ...useTripStore.getState().getSnapshot() };
    delete tripContent.meta;
    expect(tripContent).toEqual(V160_TRIP);

    const { slots, labels } = useSaveSlotStore.getState();
    expect(labels).toEqual(V160_SLOTS.labels);
    expect(slots[0]).toMatchObject({ id: expect.any(String), origin: 'local', sortOrder: 0, schemaVersion: 2 });
    expect(slots[1]).toMatchObject({ id: expect.any(String), origin: 'local', sortOrder: 1, schemaVersion: 2 });
    expect(slots[0]?.id).not.toBe('');
    expect(slots[1]?.id).not.toBe('');
    expect(slots[0]?.id).not.toBe(slots[1]?.id);
    for (const index of [0, 1] as const) {
      const slot = slots[index]!;
      const slotContent = { ...slot.data };
      const fixtureContent = { ...V160_SLOTS.slots[index]!.data };
      delete slotContent.meta;
      delete fixtureContent.meta;
      expect(slotContent).toEqual(fixtureContent);
      expect(slot.data.meta).toMatchObject({ updatedAt: slot.savedAt, schemaVersion: 2 });
    }
    expect(slots[2]).toBeNull();

    expect(useSettingsStore.getState()).toMatchObject(V160_SETTINGS);
    expect(useTimezoneStore.getState()).toMatchObject(V160_TIMEZONE);
    expect(useCurrencyStore.getState()).toMatchObject(V160_CURRENCY);
    expect(useForecastStore.getState()).toMatchObject(V160_FORECAST);
    expect(useDisclosureStore.getState()).toMatchObject({ ...V160_DISCLOSURE, groups: [] });
    expect(useConsentStore.getState()).toMatchObject(V160_CONSENT);

    const migratedKeys = [FIXTURE_KEYS.trip, FIXTURE_KEYS.saveSlots, FIXTURE_KEYS.settings, FIXTURE_KEYS.disclosure];
    const backupKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key): key is string => key?.startsWith('travel-toolkit-backup-v1.6:') === true)
      .sort();
    expect(backupKeys).toEqual(migratedKeys.map(backupKey).sort());
    for (const key of Object.values(FIXTURE_KEYS)) {
      expect(localStorage.getItem(backupKey(key)) !== null).toBe(migratedKeys.includes(key));
    }
    const quarantineKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key): key is string => key?.startsWith('travel-toolkit-quarantine:') === true);
    expect(quarantineKeys).toEqual([]);
    expect(useTripStore.getState().meta.uuid).toBe(slots[0]!.data.meta?.uuid);

    const uuid = useTripStore.getState().meta.uuid;
    const slotIds = slots.map((slot) => slot?.id ?? null);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    for (const store of stores) await store.persist.rehydrate();

    expect(setItem).not.toHaveBeenCalled();
    expect(useTripStore.getState().meta.uuid).toBe(uuid);
    expect(useSaveSlotStore.getState().slots.map((slot) => slot?.id ?? null)).toEqual(slotIds);
    expect(useSaveSlotStore.getState().slots[0]?.data.meta?.uuid).toBe(uuid);
  });
});
