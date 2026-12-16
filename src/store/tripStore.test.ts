import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { captureTripSaveIntent, completeTripSaveIntent, isTripSaveIntentCurrent, useTripStore } from './tripStore';
import { generateTripId, generateUniqueTripId } from './tripId';
import { useSettingsStore } from './settingsStore';
import { useToastStore } from './toastStore';
import { saveToSlotCoordinated, slotStateEnvelope, useSaveSlotStore } from './saveSlotStore';
import { activateLanguage } from '@/i18n';
import {
  MAX_GROUPS,
  MAX_KIDS_PER_GROUP,
  MAX_COST_ENTRIES,
  MAX_TRIP_NAME_LENGTH,
  MAX_GROUP_NAME_LENGTH,
  MAX_COST_NAME_LENGTH,
  type TripSnapshot,
} from './types';
import { V160_TRIP, LEGACY_TRIP_THEME_ONLY, CORRUPT_TRIP_ENVELOPE_99, CORRUPT_RAW, FIXTURE_KEYS } from './persistedFixtures';
import { readPersisted, rateRefresh, seedPersisted } from './persistTestHelpers';
import { resetVersionedStorageSession, storageKey, whenStoresHydrated } from './persist';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';
import { withoutPersistWrite } from './persist/versionedStorage';
import { isPersistDurabilityUnsafe } from './persist/durability';
import { isValidTripMeta } from '@/lib/tripDocument';

describe('tripStore — new actions', () => {
  beforeEach(async () => {
    await whenStoresHydrated();
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    useTripStore.getState().resetTrip();
    useTripStore.getState().markClean();
    const emptySlots = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(emptySlots), () => useSaveSlotStore.setState(emptySlots));
    useToastStore.getState().clearToasts();
    });

    it('does not clean or continue an earlier save after the trip changes', () => {
      useTripStore.getState().setTripName('Before save');
      const continuation = vi.fn();
      const intent = captureTripSaveIntent(continuation);
      useTripStore.getState().setTripName('Newer edit');
      expect(completeTripSaveIntent(intent)).toBeNull();
      expect(useTripStore.getState().isDirty).toBe(true);
      expect(useTripStore.getState().tripName).toBe('Newer edit');
      expect(continuation).not.toHaveBeenCalled();
    });

    it('refuses an earlier save after trip identity changes even with matching content', () => {
      const intent = captureTripSaveIntent();
      useTripStore.getState().loadSnapshot(intent.snapshot);
      expect(completeTripSaveIntent(intent)).toBeNull();
    });

    it('cleans and continues a confirmed unchanged save', () => {
      useTripStore.getState().setTripName('Saved');
      const continuation = vi.fn();
      expect(completeTripSaveIntent(captureTripSaveIntent(continuation))).not.toBeNull();
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(continuation).toHaveBeenCalledOnce();
    });

    it('adopts a confirmed fork only while the captured trip remains current', () => {
      useTripStore.getState().setTripName('Forked save');
      const adopted = { ...useTripStore.getState().meta, uuid: crypto.randomUUID() };
      const continuation = vi.fn();
      const intent = captureTripSaveIntent(continuation);
      expect(completeTripSaveIntent(intent, adopted)).not.toBeNull();
      expect(useTripStore.getState().meta.uuid).toBe(adopted.uuid);
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(continuation).toHaveBeenCalledOnce();
    });

    it('finishes a coordinated save that forks an existing trip identity', async () => {
      useTripStore.getState().setTripId('111111');
      expect((await useSaveSlotStore.getState().saveToSlot(0, useTripStore.getState().getSnapshot())).ok).toBe(true);
      useTripStore.getState().setTripId('222222');
      const intent = captureTripSaveIntent();
      const result = await saveToSlotCoordinated(1, intent, () => isTripSaveIntentCurrent(intent), async (_value, guard) => (
        guard() ? { ok: true, value: 'written' } : { ok: false, reason: 'conflict' }
      ));
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('save failed');
      expect(result.adopted?.uuid).not.toBe(intent.snapshot.meta?.uuid);
      expect(completeTripSaveIntent(intent, result.adopted)).not.toBeNull();
      expect(useTripStore.getState().meta.uuid).toBe(useSaveSlotStore.getState().slots[1]?.data.meta?.uuid);
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    describe('trip id and dirty state', () => {
    it('loadSnapshot ignores unknown snapshot keys', () => {
      useTripStore.getState().loadSnapshot({ ...useTripStore.getState().getSnapshot(), unexpected: 'ignored' } as TripSnapshot & { unexpected: string });
      expect(useTripStore.getState()).not.toHaveProperty('unexpected');
    });

    it('loadSnapshot repairs a snapshot with malformed couples', () => {
      useTripStore.getState().loadSnapshot({ ...useTripStore.getState().getSnapshot(), couples: 'invalid' } as unknown as TripSnapshot);
      expect(useTripStore.getState().couples).toEqual([]);
    });

    it('creates localized validation warnings in the active language', async () => {
      await activateLanguage('fr-CA');
      try {
        const previous = useTripStore.getState().tripId;
        useTripStore.getState().setTripId('bad');
        expect(useTripStore.getState().tripId).toBe(previous);
        const toasts = useToastStore.getState().toasts;
        expect(toasts[toasts.length - 1]).toMatchObject({ title: 'L’identifiant du voyage doit comporter 6 chiffres', message: 'Saisissez un identifiant numérique comme 123456.' });
      } finally { await activateLanguage('en'); }
    });
    it('setTripId accepts a valid 6-digit value', () => {
      useTripStore.getState().setTripId('123456');
      expect(useTripStore.getState().tripId).toBe('123456');
    });

    it('setTripId rejects invalid formats and raises warning toast', () => {
      const prevId = useTripStore.getState().tripId;
      useTripStore.getState().setTripId('12ab');
      expect(useTripStore.getState().tripId).toBe(prevId);
      const toasts = useToastStore.getState().toasts;
      expect(toasts[toasts.length - 1]?.title).toBe('Trip ID must be 6 digits');
    });

    it('setTripId rejects duplicates already stored in save slots', () => {
      useSaveSlotStore.setState({
        slots: [
          {
            id: 'slot-0',
            origin: 'local',
            sortOrder: 0,
            slotIndex: 0,
            schemaVersion: 1,
            label: 'Slot 1',
            tripId: '222222',
            tripName: 'Saved Trip',
            savedAt: new Date().toISOString(),
            coupleCount: 0,
            costCount: 0,
            targetCurrency: 'USD',
            data: {
              tripId: '222222',
              tripName: 'Saved Trip',
              globalMarkup: 66,
              couples: [],
              nonPayingTravellers: [],
              costs: [],
              exchangeRates: [],
              region: 'Europe',
              targetCurrency: 'USD',
            },
          },
          null,
          null,
        ],
      });

      const prevId = useTripStore.getState().tripId;
      useTripStore.getState().setTripId('222222');

      expect(useTripStore.getState().tripId).toBe(prevId);
      const toasts = useToastStore.getState().toasts;
      expect(toasts[toasts.length - 1]?.title).toBe('Duplicate trip ID');
    });

    it('a trip can be renamed back to its own slot label', async () => {
      const meta = useTripStore.getState().meta;
      const trip = useTripStore.getState().getSnapshot();
      await useSaveSlotStore.getState().saveToSlot(0, { ...trip, tripId: '222222', meta });
      useTripStore.getState().setTripId('222222');
      expect(useTripStore.getState().tripId).toBe('222222');
    });

    it('a different-uuid slot with the same label is still refused as duplicate', async () => {
      const trip = useTripStore.getState().getSnapshot();
      const slot = { ...trip, tripId: '222222', meta: { ...useTripStore.getState().meta, uuid: '22222222-2222-4222-8222-222222222222' } };
      await useSaveSlotStore.getState().saveToSlot(0, slot);
      useTripStore.getState().setTripId('222222');
      expect(useTripStore.getState().tripId).not.toBe('222222');
      const toasts = useToastStore.getState().toasts;
      expect(toasts[toasts.length - 1]?.title).toBe('Duplicate trip ID');
    });

    it('keeps legacy theme out of snapshots, loaded state, and persisted trip data', () => {
      useSettingsStore.getState().setThemePreference('system');
      const legacySnapshot = {
        ...useTripStore.getState().getSnapshot(),
        tripName: 'Legacy trip',
        theme: 'dark',
      } as TripSnapshot;

      useTripStore.getState().loadSnapshot(legacySnapshot);

      expect(useSettingsStore.getState().themePreference).toBe('system');
      expect(useTripStore.getState().getSnapshot()).not.toHaveProperty('theme');
      expect(useTripStore.getState()).not.toHaveProperty('theme');
      expect(JSON.parse(localStorage.getItem('travel-toolkit-trip-data') ?? '{}').state).not.toHaveProperty('theme');

      useTripStore.getState().resetTrip();
      expect(useSettingsStore.getState().themePreference).toBe('system');
      expect(useTripStore.getState()).not.toHaveProperty('theme');
      expect(useTripStore.getState().getSnapshot()).not.toHaveProperty('theme');
    });

    it('strips legacy trip theme during persisted-state rehydration without losing trip data', async () => {
      const currentState = useTripStore.getState().getSnapshot();
      resetCoordinatedStoreSession('trip');
      localStorage.setItem('travel-toolkit-trip-data', JSON.stringify({
        state: { ...currentState, tripName: 'Migrated trip', theme: 'dark' },
        version: 0,
      }));

      await useTripStore.persist.rehydrate();

      expect(useTripStore.getState().tripName).toBe('Migrated trip');
      expect(useTripStore.getState()).not.toHaveProperty('theme');
      expect(JSON.parse(localStorage.getItem('travel-toolkit-trip-data') ?? '{}').state).not.toHaveProperty('theme');
    });

    it('markClean resets isDirty to false', () => {
      useTripStore.getState().setTripName('Changed');
      expect(useTripStore.getState().isDirty).toBe(true);
      useTripStore.getState().markClean();
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    it('restores the previous clean baseline after markCleanForUndo, so the trip is dirty again', () => {
      useTripStore.getState().setGlobalMarkup(10);
      const token = useTripStore.getState().markCleanForUndo();
      expect(useTripStore.getState().isDirty).toBe(false);

      expect(useTripStore.getState().restoreCleanBaseline(token)).toBe(true);
      expect(useTripStore.getState().isDirty).toBe(true);
      // A second restore is refused: the baseline is no longer the one the token marked.
      expect(useTripStore.getState().restoreCleanBaseline(token)).toBe(false);
    });

    it('keeps an already clean trip clean when its baseline is restored', () => {
      const token = useTripStore.getState().markCleanForUndo();
      expect(useTripStore.getState().restoreCleanBaseline(token)).toBe(true);
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    it('recomputes against the restored baseline when the trip changed after markCleanForUndo', () => {
      const original = useTripStore.getState().globalMarkup;
      useTripStore.getState().setGlobalMarkup(10);
      const token = useTripStore.getState().markCleanForUndo();
      // Edited back to the earlier clean state before the restore: nothing is unsaved.
      useTripStore.getState().setGlobalMarkup(original);
      expect(useTripStore.getState().isDirty).toBe(true);

      useTripStore.getState().restoreCleanBaseline(token);
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    it.each(['markClean', 'loadSnapshot', 'resetTrip'] as const)(
      'refuses the restore once %s moved the baseline',
      (change) => {
        useTripStore.getState().setGlobalMarkup(10);
        const token = useTripStore.getState().markCleanForUndo();
        const store = useTripStore.getState();
        if (change === 'markClean') store.markClean();
        if (change === 'loadSnapshot') store.loadSnapshot({ ...store.getSnapshot(), tripId: '987654' });
        if (change === 'resetTrip') store.resetTrip();

        expect(useTripStore.getState().restoreCleanBaseline(token)).toBe(false);
        expect(useTripStore.getState().isDirty).toBe(false);
      }
    );

    it('keeps history undo/redo and later markClean consistent with the restored baseline', () => {
      const original = useTripStore.getState().globalMarkup;
      useTripStore.getState().setGlobalMarkup(10);
      const token = useTripStore.getState().markCleanForUndo();
      useTripStore.getState().restoreCleanBaseline(token);
      expect(useTripStore.getState().isDirty).toBe(true);

      // History undo returns to the restored baseline: clean. Redo reapplies the edit: dirty.
      useTripStore.getState().undo();
      expect(useTripStore.getState().globalMarkup).toBe(original);
      expect(useTripStore.getState().isDirty).toBe(false);
      useTripStore.getState().redo();
      expect(useTripStore.getState().globalMarkup).toBe(10);
      expect(useTripStore.getState().isDirty).toBe(true);

      useTripStore.getState().markClean();
      expect(useTripStore.getState().isDirty).toBe(false);
      useTripStore.getState().undo();
      expect(useTripStore.getState().isDirty).toBe(true);
    });
  });

  describe('setTargetCurrency', () => {
    it('sets targetCurrency without mutating couples', () => {
      useTripStore.getState().addCouple('Couple A');
      useTripStore.getState().setTargetCurrency('EUR');
      const state = useTripStore.getState();
      expect(state.targetCurrency).toBe('EUR');
      expect(state.couples).toHaveLength(1);
    });
  });

  describe('undo and redo history', () => {
    it('rejects invalid date pairs atomically', () => {
      useTripStore.getState().setTripDates('2027-02-30', '2027-03-01');
      expect(useTripStore.getState().tripStartDate).toBe('');
      expect(useTripStore.getState().tripEndDate).toBe('');
      useTripStore.getState().setTripDates('2027-03-02', '2027-03-01');
      expect(useTripStore.getState().tripStartDate).toBe('');
      expect(useTripStore.getState().tripEndDate).toBe('');
    });
    it('tracks trip dates in snapshots and undo/redo history', () => {
      useTripStore.getState().setTripDates('2027-03-04', '2027-03-04');
      expect(useTripStore.getState().getSnapshot()).toMatchObject({ tripStartDate: '2027-03-04', tripEndDate: '2027-03-04' });
      useTripStore.getState().undo();
      expect(useTripStore.getState().tripStartDate).toBe('');
      useTripStore.getState().redo();
      expect(useTripStore.getState().tripEndDate).toBe('2027-03-04');
    });
    it('undoes and redoes edits, returning to the saved clean baseline', () => {
      useTripStore.getState().setTripName('First edit');
      expect(useTripStore.getState().canUndo).toBe(true);
      useTripStore.getState().markClean();
      useTripStore.getState().setTripName('Second edit');
      expect(useTripStore.getState().isDirty).toBe(true);
      useTripStore.getState().undo();
      expect(useTripStore.getState().tripName).toBe('First edit');
      expect(useTripStore.getState().isDirty).toBe(false);
      useTripStore.getState().redo();
      expect(useTripStore.getState().tripName).toBe('Second edit');
      expect(useTripStore.getState().isDirty).toBe(true);
    });

    it('clears redo after a new edit and starts clean history after load/reset', () => {
      useTripStore.getState().setTripName('One');
      useTripStore.getState().setTripName('Two');
      useTripStore.getState().undo();
      useTripStore.getState().setTripName('Three');
      expect(useTripStore.getState().canRedo).toBe(false);
      useTripStore.getState().loadSnapshot(useTripStore.getState().getSnapshot());
      expect(useTripStore.getState().canUndo).toBe(false);
      expect(useTripStore.getState().isDirty).toBe(false);
      useTripStore.getState().resetTrip();
      expect(useTripStore.getState().canUndo).toBe(false);
      expect(useTripStore.getState().canRedo).toBe(false);
    });

    it('does not add automatic exchange-rate hydration to history or dirty state', () => {
      useTripStore.getState().markClean();
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.9 }));
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useTripStore.getState().canUndo).toBe(false);
    });

    it('ignores fetched rate changes in saved history and recalculates dirty state at the baseline', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.9 }));
      useTripStore.getState().markClean();
      useTripStore.getState().setTripName('Changed');
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.8 }));
      useTripStore.getState().undo();
      expect(useTripStore.getState().tripName).toBe('My Trip');
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useTripStore.getState().exchangeRates.find((rate) => rate.currency === 'EUR')?.rateToUSD).toBeCloseTo(1 / 0.8);
      useTripStore.getState().setTripName('Changed');
      useTripStore.getState().setTripName('My Trip');
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    it('restores exchange-rate overrides without duplicating a currency', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.9 }));
      useTripStore.getState().markClean();
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      useTripStore.getState().undo();
      expect(useTripStore.getState().exchangeRates.filter((rate) => rate.currency === 'EUR')).toHaveLength(1);
      expect(useTripStore.getState().exchangeRates.find((rate) => rate.currency === 'EUR')?.isOverridden).toBe(false);
      useTripStore.getState().redo();
      expect(useTripStore.getState().exchangeRates.filter((rate) => rate.currency === 'EUR')).toHaveLength(1);
      expect(useTripStore.getState().exchangeRates.find((rate) => rate.currency === 'EUR')?.rateToUSD).toBe(1.5);
    });

    it('clears dirty state when a nested edit returns to its saved value', () => {
      const coupleId = useTripStore.getState().addCouple('Group A');
      useTripStore.getState().addCost({ name: 'Train', currency: 'EUR', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      useTripStore.getState().markClean();
      useTripStore.getState().renameCouple(coupleId, 'Group B');
      const costId = useTripStore.getState().costs[0]!.id;
      useTripStore.getState().editCost(costId, { name: 'Flight' });
      expect(useTripStore.getState().isDirty).toBe(true);
      useTripStore.getState().editCost(costId, { name: 'Train' });
      useTripStore.getState().renameCouple(coupleId, 'Group A');
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useTripStore.getState().canUndo).toBe(true);
    });

    it('does not create history or retain dirty state for semantic no-op array updates', () => {
      useTripStore.getState().addCouple('Group A');
      useTripStore.getState().markClean();
      const canUndoBeforeNoOp = useTripStore.getState().canUndo;
      useTripStore.getState().renameCouple('missing-id', 'No change');
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useTripStore.getState().canUndo).toBe(canUndoBeforeNoOp);
    });

    it('keeps transient undo and redo availability out of persisted trip data', () => {
      useTripStore.getState().setTripName('Changed');
      const persisted = JSON.parse(localStorage.getItem('travel-toolkit-trip-data') ?? '{}').state;
      expect(persisted).not.toHaveProperty('canUndo');
      expect(persisted).not.toHaveProperty('canRedo');
    });
  });

  describe('hydrateExchangeRates', () => {
    it('inverts incoming rate and stores rateToUSD', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate).toBeDefined();
      expect(rate!.rateToUSD).toBeCloseTo(1 / 0.91, 5);
    });

    it('skips currencies where isOverridden is true', () => {
      useTripStore.getState().setExchangeRate('EUR', 1.5); // marks as overridden
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.rateToUSD).toBe(1.5); // unchanged
    });

    it('inserts new currencies not yet in store with isOverridden: false', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ GBP: 0.77 }));
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'GBP');
      expect(rate).toBeDefined();
      expect(rate!.isOverridden).toBe(false);
    });

    it('does not insert a USD entry', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ USD: 1, EUR: 0.91 }));
      const usdRate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'USD');
      expect(usdRate).toBeUndefined();
    });

    it('updates existing non-overridden rate', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.85 }));
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.rateToUSD).toBeCloseTo(1 / 0.85, 5);
    });

    it('hydrateExchangeRates writes fetchedAt asOf and source on non-overridden rates', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      expect(useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR')).toMatchObject({
        fetchedAt: '2026-11-11T09:00:00.000Z', asOf: '2026-11-10', source: 'frankfurter',
      });
    });

    it('overridden rates get no provenance', () => {
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      const before = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      expect(useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR')).toEqual(before);
    });

    it('a refresh does not set isDirty, add an undo step or bump meta', () => {
      useTripStore.getState().markClean();
      const before = useTripStore.getState().meta;
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useTripStore.getState().canUndo).toBe(false);
      expect(useTripStore.getState().meta).toEqual(before);
    });

    it('rates without provenance load unchanged and no keys are added', () => {
      const legacyRate = { currency: 'EUR', rateToUSD: 1.25, isOverridden: false };
      useTripStore.getState().loadSnapshot({ ...useTripStore.getState().getSnapshot(), exchangeRates: [legacyRate] });
      expect(useTripStore.getState().exchangeRates[0]).toEqual(legacyRate);
      expect(useTripStore.getState().exchangeRates[0]).not.toHaveProperty('fetchedAt');
      expect(useTripStore.getState().exchangeRates[0]).not.toHaveProperty('asOf');
      expect(useTripStore.getState().exchangeRates[0]).not.toHaveProperty('source');
    });
  });

  describe('setExchangeRate (updated)', () => {
    it('sets isOverridden: true on stored entry', () => {
      useTripStore.getState().setExchangeRate('EUR', 1.25);
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.isOverridden).toBe(true);
      expect(rate!.rateToUSD).toBe(1.25);
    });

    it('updates existing rate and marks as overridden', () => {
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.rateToUSD).toBe(1.5);
      expect(rate!.isOverridden).toBe(true);
    });

    it('removes fetched provenance when overriding a fetched rate in memory and storage', async () => {
      useTripStore.getState().hydrateExchangeRates({ ...rateRefresh({ EUR: 0.91 }), source: 'frankfurter' });
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR')!;
      expect(rate.isOverridden).toBe(true);
      expect(rate).not.toHaveProperty('fetchedAt');
      expect(rate).not.toHaveProperty('asOf');
      expect(rate).not.toHaveProperty('source');
      await vi.waitFor(() => {
        const persisted = readPersisted(FIXTURE_KEYS.trip)!;
        const persistedRate = (persisted.state.exchangeRates as Array<Record<string, unknown>>).find((r) => r.currency === 'EUR')!;
        expect(persistedRate.isOverridden).toBe(true);
        expect(persistedRate).not.toHaveProperty('fetchedAt');
        expect(persistedRate).not.toHaveProperty('asOf');
        expect(persistedRate).not.toHaveProperty('source');
      });
    });
  });

  describe('clearExchangeRateOverride', () => {
    it('sets isOverridden to false', () => {
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      useTripStore.getState().clearExchangeRateOverride('EUR');
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.isOverridden).toBe(false);
    });

    it('subsequent hydrateExchangeRates call overwrites the rate after override cleared', () => {
      useTripStore.getState().setExchangeRate('EUR', 1.5);
      useTripStore.getState().clearExchangeRateOverride('EUR');
      useTripStore.getState().hydrateExchangeRates(rateRefresh({ EUR: 0.91 }));
      const rate = useTripStore.getState().exchangeRates.find((r) => r.currency === 'EUR');
      expect(rate!.rateToUSD).toBeCloseTo(1 / 0.91, 5);
    });
  });

  describe('resetTrip', () => {
    it('resets targetCurrency to USD', () => {
      useTripStore.getState().setTargetCurrency('EUR');
      useTripStore.getState().resetTrip();
      expect(useTripStore.getState().targetCurrency).toBe('USD');
    });

    it('uses the current preferred currency for a new trip and selects a supporting region', () => {
      useSettingsStore.getState().setPreferredRegion(null);
      useSettingsStore.getState().setPreferredCurrency('JPY');
      useTripStore.getState().resetTrip();
      expect(useTripStore.getState()).toMatchObject({ region: 'Asia', targetCurrency: 'JPY' });
      useSettingsStore.getState().setPreferredCurrency('USD');
    });

    it('uses the selected preferred region and falls back to its default currency when needed', () => {
      useSettingsStore.getState().setPreferredRegion('Asia');
      useSettingsStore.getState().setPreferredCurrency('EUR');
      useTripStore.getState().resetTrip();
      expect(useTripStore.getState()).toMatchObject({ region: 'Asia', targetCurrency: 'HKD' });
      useSettingsStore.getState().setPreferredCurrency('USD');
      useSettingsStore.getState().setPreferredRegion(null);
    });

    it('refreshes the ledger identity revision on reset and snapshot load', () => {
      const initialRevision = useTripStore.getState().tripIdentityRevision;
      const snapshot = useTripStore.getState().getSnapshot();
      useTripStore.getState().loadSnapshot(snapshot);
      expect(useTripStore.getState().tripIdentityRevision).toBe(initialRevision + 1);
      useTripStore.getState().resetTrip();
      expect(useTripStore.getState().tripIdentityRevision).toBe(initialRevision + 2);
    });
  });
});

describe('tripStore — hard limits', () => {
  beforeEach(async () => {
    await whenStoresHydrated();
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    useTripStore.getState().resetTrip();
    useToastStore.getState().clearToasts();
    const emptySlots = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(emptySlots), () => useSaveSlotStore.setState(emptySlots));
  });

  describe('addCouple — MAX_GROUPS', () => {
    it('allows adding up to MAX_GROUPS groups', () => {
      for (let i = 0; i < MAX_GROUPS; i++) {
        useTripStore.getState().addCouple();
      }
      expect(useTripStore.getState().couples).toHaveLength(MAX_GROUPS);
    });

    it('does not add a group beyond MAX_GROUPS', () => {
      for (let i = 0; i < MAX_GROUPS; i++) {
        useTripStore.getState().addCouple();
      }
      useTripStore.getState().addCouple();
      expect(useTripStore.getState().couples).toHaveLength(MAX_GROUPS);
    });

    it('fires a warning toast when group limit is hit', () => {
      for (let i = 0; i < MAX_GROUPS; i++) {
        useTripStore.getState().addCouple();
      }
      useTripStore.getState().addCouple();
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.type).toBe('warning');
      expect(toasts[0]!.title).toBe('Group limit reached');
    });
  });

  describe('addNonPayingTraveller — MAX_KIDS_PER_GROUP', () => {
    it('allows adding up to MAX_KIDS_PER_GROUP children per group', () => {
      const id = useTripStore.getState().addCouple();
      for (let i = 0; i < MAX_KIDS_PER_GROUP; i++) {
        useTripStore.getState().addNonPayingTraveller(id);
      }
      const kids = useTripStore.getState().nonPayingTravellers.filter((t) => t.coupleId === id);
      expect(kids).toHaveLength(MAX_KIDS_PER_GROUP);
    });

    it('does not add a child beyond MAX_KIDS_PER_GROUP for a group', () => {
      const id = useTripStore.getState().addCouple();
      for (let i = 0; i < MAX_KIDS_PER_GROUP; i++) {
        useTripStore.getState().addNonPayingTraveller(id);
      }
      useTripStore.getState().addNonPayingTraveller(id);
      const kids = useTripStore.getState().nonPayingTravellers.filter((t) => t.coupleId === id);
      expect(kids).toHaveLength(MAX_KIDS_PER_GROUP);
    });

    it('fires a warning toast when child limit is hit', () => {
      const id = useTripStore.getState().addCouple();
      for (let i = 0; i < MAX_KIDS_PER_GROUP; i++) {
        useTripStore.getState().addNonPayingTraveller(id);
      }
      useTripStore.getState().addNonPayingTraveller(id);
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.type).toBe('warning');
      expect(toasts[0]!.title).toBe('Child limit reached');
    });

    it('enforces limit per group, not globally', () => {
      const id1 = useTripStore.getState().addCouple();
      const id2 = useTripStore.getState().addCouple();
      for (let i = 0; i < MAX_KIDS_PER_GROUP; i++) {
        useTripStore.getState().addNonPayingTraveller(id1);
      }
      useTripStore.getState().addNonPayingTraveller(id2);
      const kids2 = useTripStore.getState().nonPayingTravellers.filter((t) => t.coupleId === id2);
      expect(kids2).toHaveLength(1);
    });
  });

  describe('addCost — MAX_COST_ENTRIES', () => {
    const baseCost = {
      name: 'Test',
      currency: 'USD',
      value: 10,
      markupOverride: null,
      splitType: 'shared' as const,
      assignedCoupleIds: [],
      type: null,
    };

    it('allows adding up to MAX_COST_ENTRIES cost entries', () => {
      for (let i = 0; i < MAX_COST_ENTRIES; i++) {
        useTripStore.getState().addCost(baseCost);
      }
      expect(useTripStore.getState().costs).toHaveLength(MAX_COST_ENTRIES);
    });

    it('does not add a cost entry beyond MAX_COST_ENTRIES', () => {
      for (let i = 0; i < MAX_COST_ENTRIES; i++) {
        useTripStore.getState().addCost(baseCost);
      }
      useTripStore.getState().addCost(baseCost);
      expect(useTripStore.getState().costs).toHaveLength(MAX_COST_ENTRIES);
    });

    it('fires a warning toast when cost entry limit is hit', () => {
      for (let i = 0; i < MAX_COST_ENTRIES; i++) {
        useTripStore.getState().addCost(baseCost);
      }
      useTripStore.getState().addCost(baseCost);
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.type).toBe('warning');
      expect(toasts[0]!.title).toBe('Cost entry limit reached');
    });
  });

  describe('duplicateCost', () => {
    it('copies a cost with a fresh ID and inserts it after the source', () => {
      const addCost = useTripStore.getState().addCost;
      addCost({
        name: 'Before',
        currency: 'USD',
        value: 10,
        markupOverride: null,
        splitType: 'shared',
        assignedCoupleIds: [],
      });
      addCost({
        name: 'Stay',
        currency: 'EUR',
        value: 120.5,
        markupOverride: 17,
        splitType: 'subset',
        assignedCoupleIds: ['couple-a', 'couple-b'],
        type: 'accommodation',
      });
      addCost({
        name: 'After',
        currency: 'JPY',
        value: 50,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['couple-c'],
      });

      const originalCosts = useTripStore.getState().costs;
      const source = originalCosts[1]!;
      const originalOrder = originalCosts.map((cost) => cost.id);
      useTripStore.getState().markClean();

      useTripStore.getState().duplicateCost(source.id);

      const state = useTripStore.getState();
      const orderedCosts = [...state.costs].sort((a, b) => a.sortOrder - b.sortOrder);
      const duplicate = orderedCosts[2]!;
      expect(duplicate).toMatchObject({
        name: 'Stay',
        currency: 'EUR',
        value: 120.5,
        markupOverride: 17,
        splitType: 'subset',
        assignedCoupleIds: ['couple-a', 'couple-b'],
        type: 'accommodation',
      });
      expect(duplicate.id).not.toBe(source.id);
      expect(duplicate.assignedCoupleIds).not.toBe(source.assignedCoupleIds);
      expect(orderedCosts.map((cost) => cost.id)).toEqual([
        originalOrder[0],
        source.id,
        duplicate.id,
        originalOrder[2],
      ]);
      expect(orderedCosts.map((cost) => cost.sortOrder)).toEqual([0, 1, 2, 3]);
      expect(state.isDirty).toBe(true);
    });

    it('does not duplicate beyond MAX_COST_ENTRIES and emits the existing warning', () => {
      const cost = {
        name: 'Test',
        currency: 'USD',
        value: 10,
        markupOverride: null,
        splitType: 'shared' as const,
        assignedCoupleIds: [],
      };
      for (let i = 0; i < MAX_COST_ENTRIES; i++) {
        useTripStore.getState().addCost(cost);
      }
      useTripStore.getState().markClean();

      const sourceId = useTripStore.getState().costs[0]!.id;
      useTripStore.getState().duplicateCost(sourceId);

      expect(useTripStore.getState().costs).toHaveLength(MAX_COST_ENTRIES);
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(useToastStore.getState().toasts).toMatchObject([
        {
          type: 'warning',
          title: 'Cost entry limit reached',
        },
      ]);
    });
  });

  describe('deleteCosts', () => {
    it('removes all matching cost entries in one action', () => {
      useTripStore.getState().addCost({ name: 'Hotel', currency: 'USD', value: 50, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      useTripStore.getState().addCost({ name: 'Taxi', currency: 'USD', value: 20, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      useTripStore.getState().addCost({ name: 'Lunch', currency: 'USD', value: 15, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });

      const costs = useTripStore.getState().costs;
      useTripStore.getState().markClean();
      useTripStore.getState().deleteCosts([costs[0]!.id, costs[2]!.id]);

      expect(useTripStore.getState().costs.map((cost) => cost.name)).toEqual(['Taxi']);
      expect(useTripStore.getState().isDirty).toBe(true);
    });

    it('ignores an empty bulk delete request', () => {
      useTripStore.getState().addCost({ name: 'Hotel', currency: 'USD', value: 50, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      useTripStore.getState().markClean();

      useTripStore.getState().deleteCosts([]);

      expect(useTripStore.getState().costs).toHaveLength(1);
      expect(useTripStore.getState().isDirty).toBe(false);
    });
  });

  describe('string length truncation', () => {
    it('setTripName truncates at MAX_TRIP_NAME_LENGTH', () => {
      const long = 'x'.repeat(MAX_TRIP_NAME_LENGTH + 20);
      useTripStore.getState().setTripName(long);
      expect(useTripStore.getState().tripName).toHaveLength(MAX_TRIP_NAME_LENGTH);
    });

    it('renameCouple truncates at MAX_GROUP_NAME_LENGTH', () => {
      const id = useTripStore.getState().addCouple();
      const long = 'x'.repeat(MAX_GROUP_NAME_LENGTH + 20);
      useTripStore.getState().renameCouple(id, long);
      const couple = useTripStore.getState().couples.find((c) => c.id === id)!;
      expect(couple.name).toHaveLength(MAX_GROUP_NAME_LENGTH);
    });

    it('addCost truncates name at MAX_COST_NAME_LENGTH', () => {
      const long = 'x'.repeat(MAX_COST_NAME_LENGTH + 20);
      useTripStore.getState().addCost({ name: long, currency: 'USD', value: 5, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      expect(useTripStore.getState().costs[0]!.name).toHaveLength(MAX_COST_NAME_LENGTH);
    });

    it('editCost truncates name at MAX_COST_NAME_LENGTH', () => {
      useTripStore.getState().addCost({ name: 'Original', currency: 'USD', value: 5, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
      const id = useTripStore.getState().costs[0]!.id;
      const long = 'x'.repeat(MAX_COST_NAME_LENGTH + 20);
      useTripStore.getState().editCost(id, { name: long });
      expect(useTripStore.getState().costs[0]!.name).toHaveLength(MAX_COST_NAME_LENGTH);
    });
  });
});

describe('tripStore — trip IDs and copies', () => {
  beforeEach(async () => {
    await whenStoresHydrated();
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    useTripStore.getState().resetTrip();
    useTripStore.getState().markClean();
    const emptySlots = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(emptySlots), () => useSaveSlotStore.setState(emptySlots));
    useToastStore.getState().clearToasts();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates 6-digit trip IDs for new trips', () => {
    expect(generateTripId()).toMatch(/^\d{6}$/);
    expect(useTripStore.getState().tripId).toMatch(/^\d{6}$/);
  });

  it('retries unique trip IDs on collision and throws after the attempt limit', () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(0.5);
    expect(generateUniqueTripId(['100000'])).toBe('550000');

    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(() => generateUniqueTripId(new Set(['100000']), 3)).toThrow();
  });

  it('saving a copy leaves the live trip unchanged and avoids its ID', async () => {
    useTripStore.getState().addCouple('Group A');
    useTripStore.getState().markClean();
    const live = useTripStore.getState().getSnapshot();
    await useSaveSlotStore.getState().saveToSlot(0, live);

    const result = await useSaveSlotStore.getState().saveCopyToSlot(1, live, [live.tripId]);

    expect(result.ok, JSON.stringify(result)).toBe(true);
    const state = useTripStore.getState();
    expect(state.tripId).toBe(live.tripId);
    expect(state.tripName).toBe(live.tripName);
    expect(state.couples).toBe(live.couples);
    expect(state.isDirty).toBe(false);
    expect(useSaveSlotStore.getState().slots[1]?.tripId).not.toBe(live.tripId);
  });
});

describe('tripStore — save slot forks', () => {
  beforeEach(async () => {
    await whenStoresHydrated();
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    useTripStore.getState().resetTrip();
    useTripStore.getState().markClean();
    const emptySlots = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(emptySlots), () => useSaveSlotStore.setState(emptySlots));
  });

  it('the working trip adopts the fork meta and is not dirty after markClean', async () => {
    const live = useTripStore.getState().getSnapshot();
    useTripStore.getState().markClean();
    const firstSave = await useSaveSlotStore.getState().saveToSlot(0, live);
    expect(firstSave.ok, JSON.stringify(firstSave)).toBe(true);
    expect((await useSaveSlotStore.getState().saveToSlot(1, { ...live, tripId: live.tripId === '999999' ? '999998' : '999999' })).ok).toBe(true);

    const forkMeta = useSaveSlotStore.getState().slots[1]!.data.meta!;
    expect(forkMeta.uuid).not.toBe(live.meta!.uuid);
    expect(forkMeta.forkedFrom).toBe(live.meta!.uuid);
    expect(useTripStore.getState().meta).toEqual(forkMeta);
    expect(useTripStore.getState().isDirty).toBe(false);
  });
});

describe('tripStore — sync-ready metadata migration', () => {
  beforeEach(async () => {
    await navigator.locks.request(`travel-toolkit:${FIXTURE_KEYS.trip}`, { mode: 'exclusive' }, () => undefined);
    localStorage.clear();
    resetVersionedStorageSession();
    resetCoordinatedStoreSession('trip');
    await useTripStore.persist.rehydrate();
    useTripStore.getState().resetTrip();
    await navigator.locks.request(`travel-toolkit:${FIXTURE_KEYS.trip}`, { mode: 'exclusive' }, () => undefined);
    useSettingsStore.setState(useSettingsStore.getInitialState(), true);
    useToastStore.getState().clearToasts();
  });

  afterEach(() => {
    resetVersionedStorageSession();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('migrates a v1.6.0 trip once: meta added, backup written, content unchanged', async () => {
    seedPersisted(FIXTURE_KEYS.trip, V160_TRIP, 0);
    await useTripStore.persist.rehydrate();
    const persisted = readPersisted(FIXTURE_KEYS.trip);
    expect(isValidTripMeta(persisted?.state.meta)).toBe(true);
    expect(localStorage.getItem(`travel-toolkit-backup-v1.6:${FIXTURE_KEYS.trip}`)).not.toBeNull();
    const { meta: _meta, ...content } = useTripStore.getState().getSnapshot();
    expect(content).toEqual(V160_TRIP);
  });

  it('two further rehydrations keep the same uuid and perform no write', async () => {
    seedPersisted(FIXTURE_KEYS.trip, V160_TRIP, 0);
    await useTripStore.persist.rehydrate();
    const uuid = useTripStore.getState().meta.uuid;
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await useTripStore.persist.rehydrate();
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().meta.uuid).toBe(uuid);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('keeps meta outside undo history', () => {
    const uuid = useTripStore.getState().meta.uuid;
    useTripStore.getState().setTripName('History test');
    useTripStore.getState().undo();
    expect(useTripStore.getState().meta.uuid).toBe(uuid);
  });

  it('adopts a legacy trip theme into settings when the trip rehydrates first', async () => {
    useSettingsStore.setState(useSettingsStore.getInitialState(), true);
    seedPersisted(FIXTURE_KEYS.trip, LEGACY_TRIP_THEME_ONLY, 0);
    await useTripStore.persist.rehydrate();
    expect(useSettingsStore.getState().themePreference).toBe('dark');
  });

  it('loads defaults and quarantines a newer envelope without overwriting it', async () => {
    useToastStore.getState().clearToasts();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const raw = JSON.stringify(CORRUPT_TRIP_ENVELOPE_99);
    resetCoordinatedStoreSession('trip');
    localStorage.setItem(FIXTURE_KEYS.trip, raw);
    await useTripStore.persist.rehydrate();
    expect(localStorage.getItem(FIXTURE_KEYS.trip)).toBe(raw);
    useTripStore.getState().setTripName('X');
    expect(localStorage.getItem(FIXTURE_KEYS.trip)).toBe(raw);
    expect(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.trip}`)).not.toBeNull();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ title: 'Could not save trip', message: 'Your data remains available in this browser. Try saving again.' });
    expect(useToastStore.getState().toasts.at(-1)?.action).toBeUndefined();
    localStorage.setItem(FIXTURE_KEYS.trip, JSON.stringify({ state: useTripStore.getState().getSnapshot(), version: 0 }));
    resetVersionedStorageSession();
    resetCoordinatedStoreSession('trip');
  });

  it('quarantines an unparseable value and loads defaults', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    resetCoordinatedStoreSession('trip');
    localStorage.setItem(FIXTURE_KEYS.trip, CORRUPT_RAW);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().tripName).toBe('My Trip');
    expect(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.trip}`)).not.toBeNull();
  });

  it('deduplicates repeated autosave conflict toasts across edits', async () => {
    useToastStore.getState().clearToasts();
    const pushToast = vi.spyOn(useToastStore.getState(), 'pushToast');
    const baseline = localStorage.getItem(FIXTURE_KEYS.trip);
    expect(baseline).not.toBeNull();
    const interveningWrite = `${baseline} `;
    localStorage.setItem(FIXTURE_KEYS.trip, interveningWrite);

    useTripStore.getState().setTripName('First conflicted autosave');
    await vi.waitFor(() => expect(pushToast).toHaveBeenCalledTimes(1));
    expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({
      type: 'error',
      title: 'Could not save trip',
      message: expect.stringContaining('Another tab changed saved data'),
    }));
    await vi.waitFor(() => expect(isPersistDurabilityUnsafe(['trip'])).toBe(true));
    expect(pushToast).toHaveBeenCalledTimes(1);

    useTripStore.getState().setTripName('Second conflicted autosave');
    useTripStore.getState().setGlobalMarkup(25);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(pushToast).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(1);
    expect(useTripStore.getState().tripName).toBe('Second conflicted autosave');
    expect(localStorage.getItem(FIXTURE_KEYS.trip)).toBe(interveningWrite);
    await useTripStore.persist.rehydrate();
  });

  it('offers a retry after a failed initial read and rehydrates when no edits occurred', async () => {
    useToastStore.getState().clearToasts();
    const saved = { ...useTripStore.getState().getSnapshot(), tripName: 'Recovered trip' };
    localStorage.setItem(FIXTURE_KEYS.trip, JSON.stringify({ state: saved, version: 0 }));
    resetCoordinatedStoreSession('trip');
    let failRead = true;
    const originalGetItem = Storage.prototype.getItem;
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === FIXTURE_KEYS.trip && failRead) { failRead = false; throw new DOMException('read blocked', 'SecurityError'); }
      return originalGetItem.call(this, key);
    });
    await useTripStore.persist.rehydrate();
    const retry = useToastStore.getState().toasts.at(-1)?.action;
    expect(retry?.label).toBe('Retry');
    getItem.mockRestore();
    retry?.onAction();
    await vi.waitFor(() => expect(useTripStore.getState().tripName).toBe('Recovered trip'));
    expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(0);
  });

  it('keeps edits sticky after a failed initial read instead of adopting data on retry', async () => {
    useToastStore.getState().clearToasts();
    const saved = { ...useTripStore.getState().getSnapshot(), tripName: 'Remote trip' };
    localStorage.setItem(FIXTURE_KEYS.trip, JSON.stringify({ state: saved, version: 0 }));
    resetCoordinatedStoreSession('trip');
    let failRead = true;
    const originalGetItem = Storage.prototype.getItem;
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === FIXTURE_KEYS.trip && failRead) { failRead = false; throw new DOMException('read blocked', 'SecurityError'); }
      return originalGetItem.call(this, key);
    });
    await useTripStore.persist.rehydrate();
    useTripStore.getState().setTripName('Local edit');
    await vi.waitFor(() => expect(isPersistDurabilityUnsafe(['trip'])).toBe(true));
    const retry = useToastStore.getState().toasts.at(-1)?.action;
    getItem.mockRestore();
    retry?.onAction();
    await vi.waitFor(() => expect(isPersistDurabilityUnsafe(['trip'])).toBe(true));
    expect(useTripStore.getState().tripName).toBe('Local edit');
    expect(JSON.parse(localStorage.getItem(FIXTURE_KEYS.trip)!).state.tripName).toBe('Remote trip');
    expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(1);
  });

  it('re-offers a retry toast when a retried initial read fails again before recovering', async () => {
    useToastStore.getState().clearToasts();
    const saved = { ...useTripStore.getState().getSnapshot(), tripName: 'Recovered after two retries' };
    localStorage.setItem(FIXTURE_KEYS.trip, JSON.stringify({ state: saved, version: 0 }));
    resetCoordinatedStoreSession('trip');
    let failuresLeft = 2;
    const originalGetItem = Storage.prototype.getItem;
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === FIXTURE_KEYS.trip && failuresLeft > 0) {
        failuresLeft -= 1;
        throw new DOMException('read blocked', 'SecurityError');
      }
      return originalGetItem.call(this, key);
    });
    await useTripStore.persist.rehydrate();
    const firstToast = useToastStore.getState().toasts.at(-1)!;
    expect(firstToast.action?.label).toBe('Retry');

    firstToast.action!.onAction();
    useToastStore.getState().removeToast(firstToast.id);

    await vi.waitFor(() => {
      const secondToast = useToastStore.getState().toasts.find((toast) => toast.title === 'Could not save trip');
      expect(secondToast?.action?.label).toBe('Retry');
    });

    const secondToast = useToastStore.getState().toasts.find((toast) => toast.title === 'Could not save trip')!;
    getItem.mockRestore();
    secondToast.action!.onAction();
    useToastStore.getState().removeToast(secondToast.id);
    await vi.waitFor(() => expect(useTripStore.getState().tripName).toBe('Recovered after two retries'));
    expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(0);
  });

});
