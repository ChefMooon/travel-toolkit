import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { whenStoresHydrated } from './persist/hydration';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';
import { getTripSaveStatus, useSaveSlotStore } from './saveSlotStore';
import { useTripStore } from './tripStore';
import { useToastStore } from './toastStore';
import type { SaveSlot, TripSnapshot } from './types';
import { hasUnsavedWork, useTripSaveStatus } from './useTripSaveStatus';

const emptyTrip: TripSnapshot = {
  tripId: '111111',
  tripName: 'Trip',
  globalMarkup: 66,
  couples: [],
  nonPayingTravellers: [],
  costs: [],
  exchangeRates: [],
  region: 'Europe',
  targetCurrency: 'USD',
};
const tripWithContent: TripSnapshot = {
  ...emptyTrip,
  couples: [{ id: 'couple-a', name: 'Group A', colorIndex: 1, iconIndex: 1, sortOrder: 0 }],
};

describe('hasUnsavedWork', () => {
  it('is true when the trip differs from its slot even if not dirty (after a reload)', () => {
    const slot: SaveSlot = {
      id: 'slot-0', origin: 'local', sortOrder: 0,
      slotIndex: 0, schemaVersion: 1, label: 'Slot 1', tripId: '111111', tripName: 'Trip',
      savedAt: '', coupleCount: 0, costCount: 0, targetCurrency: 'USD', data: emptyTrip,
    };
    const status = getTripSaveStatus([slot, null, null], tripWithContent, false);

    expect(status.type).toBe('unsaved-changes');
    expect(hasUnsavedWork(status, tripWithContent, false)).toBe(true);
  });

  it('is false when the trip matches its slot', () => {
    expect(hasUnsavedWork({ type: 'saved', slotIndex: 0 }, tripWithContent, true)).toBe(false);
  });

  it('is false for a pristine new trip', () => {
    expect(hasUnsavedWork({ type: 'not-saved', hasUnsavedChanges: false }, emptyTrip, false)).toBe(false);
  });

  it('is true for an unsaved trip with content or edits', () => {
    const status = { type: 'not-saved', hasUnsavedChanges: false } as const;
    expect(hasUnsavedWork(status, tripWithContent, false)).toBe(true);
    expect(hasUnsavedWork(status, { ...emptyTrip, costs: [{ id: 'c', name: 'C', currency: 'USD', value: 1, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0 }] }, false)).toBe(true);
    expect(hasUnsavedWork(status, { ...emptyTrip, nonPayingTravellers: [{ id: 'k', label: 'Child 1', coupleId: 'couple-a' }] }, false)).toBe(true);
    expect(hasUnsavedWork(status, emptyTrip, true)).toBe(true);
  });
});

describe('useTripSaveStatus', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetCoordinatedStoreSession('trip');
    resetCoordinatedStoreSession('saveSlots');
    await whenStoresHydrated();
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    useSaveSlotStore.setState({ slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
    useTripStore.getState().resetTrip();
    useTripStore.getState().markClean();
    useToastStore.getState().clearToasts();
  });

  it('tracks the home slot and unsaved work as the trip and slots change', async () => {
    const { result } = renderHook(() => useTripSaveStatus());
    expect(result.current).toEqual({
      status: { type: 'not-saved', hasUnsavedChanges: false },
      homeSlotIndex: -1,
      hasUnsavedWork: false,
    });

    await act(async () => {
      await useSaveSlotStore.getState().saveToSlot(1, useTripStore.getState().getSnapshot());
      useTripStore.getState().markClean();
    });
    expect(result.current.status.type).toBe('saved');
    expect(result.current.homeSlotIndex).toBe(1);
    expect(result.current.hasUnsavedWork).toBe(false);

    act(() => {
      useTripStore.getState().addCouple('Group A');
    });
    expect(result.current.status.type).toBe('unsaved-changes');
    expect(result.current.homeSlotIndex).toBe(1);
    expect(result.current.hasUnsavedWork).toBe(true);
  });

  it('home slot is found by uuid when the trip ID changes', () => {
    const trip = { ...tripWithContent, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    const slot: SaveSlot = { id: 'slot-0', origin: 'local', sortOrder: 0, slotIndex: 0, schemaVersion: 2, label: 'Slot 1', tripId: '222222', tripName: 'Trip', savedAt: '', coupleCount: 1, costCount: 0, targetCurrency: 'USD', data: { ...trip, tripId: '222222' } };
    expect(getTripSaveStatus([slot, null, null], { ...trip, tripId: '333333' }, false)).toMatchObject({ type: 'unsaved-changes', slotIndex: 0 });
  });

  it('keeps the same result object when unrelated trip state changes', () => {
    const { result } = renderHook(() => useTripSaveStatus());
    const first = result.current;

    act(() => {
      useTripStore.getState().setDateDraftError('draft');
    });
    expect(result.current).toBe(first);
  });
});
