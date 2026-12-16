import { beforeEach, describe, expect, it } from 'vitest';
import { getTripSaveStatus, normalizePersistedSaveSlotState, useSaveSlotStore } from './saveSlotStore';
import { useTripStore } from './tripStore';
import { useToastStore } from './toastStore';
import { normalizeExtraCurrencies, SAVE_SLOT_SCHEMA_VERSION, type CostEntry, type TripSnapshot } from './types';
import { hasUnsavedWork } from './useTripSaveStatus';

const store = () => useTripStore.getState();

function oldSnapshot(): TripSnapshot {
  return {
    tripId: '123456',
    tripName: 'Old',
    globalMarkup: 66,
    couples: [],
    nonPayingTravellers: [],
    costs: [],
    exchangeRates: [],
    region: 'Europe',
    targetCurrency: 'USD',
  };
}

function addCost(currency: string): void {
  store().addCost({
    name: 'Cost',
    currency,
    value: 10,
    markupOverride: null,
    splitType: 'shared',
    assignedCoupleIds: [],
  });
}

beforeEach(() => {
  store().resetTrip();
  store().markClean();
  useSaveSlotStore.setState({ slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
  useToastStore.getState().clearToasts();
  localStorage.clear();
});

describe('normalizeExtraCurrencies', () => {
  it('accepts supported string codes, normalizes, deduplicates, and sorts', () => {
    expect(normalizeExtraCurrencies([' jpy ', 'THB', 'JPY', 'xyz', '', 3, null])).toEqual(['JPY', 'THB']);
  });

  it('returns an empty list for non-arrays', () => {
    expect(normalizeExtraCurrencies(undefined)).toEqual([]);
    expect(normalizeExtraCurrencies('JPY')).toEqual([]);
    expect(normalizeExtraCurrencies({ currency: 'JPY' })).toEqual([]);
  });
});

describe('extra currency actions', () => {
  it('adds normalized values and treats each add and remove as one undo step', () => {
    store().addExtraCurrency(' jpy ');
    expect(store().extraCurrencies).toEqual(['JPY']);
    expect(store().isDirty).toBe(true);

    store().undo();
    expect(store().extraCurrencies).toEqual([]);
    expect(store().isDirty).toBe(false);
    store().redo();
    expect(store().extraCurrencies).toEqual(['JPY']);
    expect(store().isDirty).toBe(true);

    store().removeExtraCurrency('jpy');
    expect(store().extraCurrencies).toEqual([]);
    store().undo();
    expect(store().extraCurrencies).toEqual(['JPY']);
    store().redo();
    expect(store().extraCurrencies).toEqual([]);
  });

  it('does not change state, dirty status, or undo history for invalid/duplicate adds or protected/absent removes', () => {
    store().markClean();
    store().addExtraCurrency('XYZ');
    expect(store().extraCurrencies).toEqual([]);
    expect(store().isDirty).toBe(false);
    expect(store().canUndo).toBe(false);

    store().addExtraCurrency('JPY');
    store().markClean();
    const afterAdd = store();
    store().addExtraCurrency('jpy');
    expect(store()).toBe(afterAdd);
    expect(store().isDirty).toBe(false);
    expect(store().canUndo).toBe(afterAdd.canUndo);

    addCost('JPY');
    store().markClean();
    const inUse = store();
    store().removeExtraCurrency('jpy');
    expect(store()).toBe(inUse);
    expect(store().isDirty).toBe(false);
    expect(store().canUndo).toBe(inUse.canUndo);

    store().removeExtraCurrency('THB');
    expect(store()).toBe(inUse);
    expect(store().isDirty).toBe(false);

    store().deleteCosts(store().costs.map((cost: CostEntry) => cost.id));
    store().setTargetCurrency('JPY');
    const targetInUse = store();
    store().removeExtraCurrency('JPY');
    expect(store()).toBe(targetInUse);
  });

  it('prevents removing the target currency even when no cost uses it', () => {
    store().addExtraCurrency('JPY');
    store().setTargetCurrency('JPY');
    store().markClean();
    const before = store();

    store().removeExtraCurrency('JPY');

    expect(store()).toBe(before);
    expect(store().extraCurrencies).toEqual(['JPY']);
    expect(store().isDirty).toBe(false);
  });
});

describe('extra currency snapshots and persistence', () => {
  it('emits extras from getSnapshot and clears them when loading an older trip without the field', () => {
    store().addExtraCurrency('JPY');
    expect(store().getSnapshot().extraCurrencies).toEqual(['JPY']);

    store().loadSnapshot(oldSnapshot());
    expect(store().extraCurrencies).toEqual([]);
    expect(store().getSnapshot().extraCurrencies).toEqual([]);
    expect(store().isDirty).toBe(false);
  });

  it('normalizes extras from persisted trip data', async () => {
    localStorage.setItem('travel-toolkit-trip-data', JSON.stringify({
      state: { ...oldSnapshot(), extraCurrencies: [' jpy ', 'JPY', 'XYZ', null] },
      version: 0,
    }));

    await useTripStore.persist.rehydrate();

    expect(store().extraCurrencies).toEqual(['JPY']);
    expect(store().isDirty).toBe(false);
  });

  it('survives save to slot, load from slot, and saved copies', () => {
    store().addExtraCurrency('THB');
    store().addExtraCurrency('JPY');
    const snapshot = store().getSnapshot();

    expect(useSaveSlotStore.getState().saveToSlot(0, snapshot).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]!.data.extraCurrencies).toEqual(['JPY', 'THB']);
    const copy = useSaveSlotStore.getState().saveCopyToSlot(1, snapshot, []);
    expect(copy.ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[1]!.data.extraCurrencies).toEqual(['JPY', 'THB']);

    store().resetTrip();
    store().loadSnapshot(useSaveSlotStore.getState().loadFromSlot(0)!);
    expect(store().extraCurrencies).toEqual(['JPY', 'THB']);
  });

  it('keeps empty extras absent so legacy saves remain JSON-identical and report saved', () => {
    expect(SAVE_SLOT_SCHEMA_VERSION).toBe(2);
    const legacy = oldSnapshot();
    const live = { ...legacy, extraCurrencies: [] };
    const savedLegacy = normalizePersistedSaveSlotState({
      slots: [{
        id: 'slot-0', origin: 'local', sortOrder: 0,
        slotIndex: 0,
        schemaVersion: 1,
        label: 'Slot 1',
        tripId: legacy.tripId,
        tripName: legacy.tripName,
        savedAt: '2026-01-01T00:00:00.000Z',
        coupleCount: 0,
        costCount: 0,
        targetCurrency: 'USD',
        data: legacy,
      }],
    }).slots[0]!;
    const savedEmpty = normalizePersistedSaveSlotState({
      slots: [{ ...savedLegacy, data: live }],
    }).slots[0]!;

    expect(savedEmpty.data).not.toHaveProperty('extraCurrencies');
    expect(JSON.stringify(savedEmpty.data)).toBe(JSON.stringify(savedLegacy.data));
    expect(getTripSaveStatus([savedLegacy, null, null], live, false)).toEqual({ type: 'saved', slotIndex: 0 });
  });
});

describe('hasUnsavedWork with extra currencies', () => {
  it('does not count extras alone as unsaved work', () => {
    const extrasOnly = { ...oldSnapshot(), extraCurrencies: ['JPY'] };
    expect(hasUnsavedWork({ type: 'not-saved', hasUnsavedChanges: false }, extrasOnly, false)).toBe(false);
  });
});
