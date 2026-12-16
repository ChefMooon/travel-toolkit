import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTripStore } from './tripStore';
import { getTripSaveStatus, normalizePersistedSaveSlotState, useSaveSlotStore } from './saveSlotStore';
import { slotStateEnvelope } from './saveSlotStore';
import { useToastStore } from './toastStore';
import { hasUnsavedWork } from './useTripSaveStatus';
import { MAX_STOPS, SAVE_SLOT_SCHEMA_VERSION, type CostEntry, type TripSnapshot } from './types';
import { whenStoresHydrated } from './persist/hydration';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';
import { storageKey } from './persist/keys';
import { withoutPersistWrite } from './persist/versionedStorage';
import { getPersistDurabilitySnapshot } from './persist/durability';

const store = () => useTripStore.getState();

function addCost(name = 'Cost', extra: Partial<CostEntry> = {}): string {
  store().addCost({ name, currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], ...extra });
  const costs = store().costs;
  return costs[costs.length - 1]!.id;
}

function oldSnapshot(): TripSnapshot {
  return {
    tripId: '123456',
    tripName: 'Old',
    globalMarkup: 66,
    couples: [],
    nonPayingTravellers: [],
    costs: [{ id: 'c1', name: 'Hotel', currency: 'USD', value: 5, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0 }],
    exchangeRates: [],
    region: 'Europe',
    targetCurrency: 'USD',
    tripStartDate: '',
    tripEndDate: '',
  };
}

beforeEach(async () => {
  localStorage.clear();
  resetCoordinatedStoreSession('trip');
  resetCoordinatedStoreSession('saveSlots');
  await whenStoresHydrated();
  await useTripStore.persist.rehydrate();
  await useSaveSlotStore.persist.rehydrate();
  store().resetTrip();
  store().markClean();
  await vi.waitFor(() => expect(getPersistDurabilitySnapshot().split(':')[0]).toBe('0'));
  resetCoordinatedStoreSession('trip');
  await useTripStore.persist.rehydrate();
  await vi.waitFor(() => expect(getPersistDurabilitySnapshot()).toBe('0:0'));
  const emptySlots = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
  withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(emptySlots), () => useSaveSlotStore.setState(emptySlots));
  useToastStore.getState().clearToasts();
  localStorage.clear();
});

describe('stop actions', () => {
  it('adds stops in order with ids and marks dirty', () => {
    const a = store().addStop({ label: ' Paris ', code: 'CDG' })!;
    const b = store().addStop({ label: 'Rome' })!;
    expect(store().stops.map((s) => s.id)).toEqual([a, b]);
    expect(store().stops[0]).toEqual({ id: a, label: 'Paris', code: 'CDG' });
    expect(store().isDirty).toBe(true);
  });

  it('rejects empty labels and the stop limit', () => {
    expect(store().addStop({ label: '   ' })).toBeNull();
    for (let i = 0; i < MAX_STOPS; i++) store().addStop({ label: `S${i}` });
    expect(store().stops).toHaveLength(MAX_STOPS);
    expect(store().addStop({ label: 'extra' })).toBeNull();
    expect(store().stops).toHaveLength(MAX_STOPS);
  });

  it('updates a stop, can clear fields, and ignores an empty label', () => {
    const id = store().addStop({ label: 'Paris', code: 'P', arriveDate: '2026-05-01' })!;
    store().updateStop(id, { label: 'Lyon', code: undefined });
    expect(store().stops[0]).toEqual({ id, label: 'Lyon', arriveDate: '2026-05-01' });
    store().updateStop(id, { label: '  ' });
    expect(store().stops[0]!.label).toBe('Lyon');
    store().updateStop(id, { departDate: 'bad' });
    expect(store().stops[0]!.departDate).toBeUndefined();
  });

  it('removeStop demotes referencing costs in one undo step and deletes no cost', () => {
    const a = store().addStop({ label: 'A' })!;
    const b = store().addStop({ label: 'B' })!;
    const c = store().addStop({ label: 'C' })!;
    const c1 = addCost('stop', { location: { kind: 'stop', stopId: a } });
    const c2 = addCost('leg-from', { location: { kind: 'leg', fromStopId: a, toStopId: b } });
    const c3 = addCost('leg-to', { location: { kind: 'leg', fromStopId: c, toStopId: a } });
    const c4 = addCost('other', { location: { kind: 'stop', stopId: b }, date: '2026-05-01' });
    const c5 = addCost('trip', { location: { kind: 'trip' } });
    const before = store().costs;

    store().removeStop(a);

    const costs = store().costs;
    expect(costs).toHaveLength(5);
    expect(store().stops.map((s) => s.id)).toEqual([b, c]);
    for (const id of [c1, c2, c3]) expect('location' in costs.find((x) => x.id === id)!).toBe(false);
    expect(costs.find((x) => x.id === c4)).toBe(before.find((x) => x.id === c4));
    expect(costs.find((x) => x.id === c5)!.location).toEqual({ kind: 'trip' });

    store().undo();
    expect(store().stops.map((s) => s.id)).toEqual([a, b, c]);
    expect(store().costs.find((x) => x.id === c2)!.location).toEqual({ kind: 'leg', fromStopId: a, toStopId: b });
    expect(store().costs.find((x) => x.id === c1)!.location).toEqual({ kind: 'stop', stopId: a });
    store().redo();
    expect(store().stops.map((s) => s.id)).toEqual([b, c]);
    expect('location' in store().costs.find((x) => x.id === c1)!).toBe(false);
  });

  it('removeStop of an unknown id is a no-op', () => {
    store().addStop({ label: 'A' });
    store().markClean();
    store().removeStop('nope');
    expect(store().isDirty).toBe(false);
  });

  it('reorderStops keeps links and never drops stops', () => {
    const a = store().addStop({ label: 'A' })!;
    const b = store().addStop({ label: 'B' })!;
    const c = store().addStop({ label: 'C' })!;
    const costId = addCost('x', { location: { kind: 'leg', fromStopId: a, toStopId: c } });
    store().reorderStops([c, b, a]);
    expect(store().stops.map((s) => s.id)).toEqual([c, b, a]);
    expect(store().costs.find((x) => x.id === costId)!.location).toEqual({ kind: 'leg', fromStopId: a, toStopId: c });
    store().reorderStops([b, 'unknown', b]);
    expect(store().stops.map((s) => s.id)).toEqual([b, c, a]);
  });

  it('bulkSetLocation sets, clears and ignores dangling locations', () => {
    const a = store().addStop({ label: 'A' })!;
    const c1 = addCost('1');
    const c2 = addCost('2');
    const c3 = addCost('3');
    store().bulkSetLocation([c1, c2], { kind: 'stop', stopId: a });
    expect(store().costs.map((c) => c.location)).toEqual([{ kind: 'stop', stopId: a }, { kind: 'stop', stopId: a }, undefined]);
    store().bulkSetLocation([c1], { kind: 'stop', stopId: 'dangling' });
    expect(store().costs[0]!.location).toEqual({ kind: 'stop', stopId: a });
    store().bulkSetLocation([c1], undefined);
    expect('location' in store().costs.find((c) => c.id === c1)!).toBe(false);
    expect(store().costs.find((c) => c.id === c2)!.location).toEqual({ kind: 'stop', stopId: a });
    expect('location' in store().costs.find((c) => c.id === c3)!).toBe(false);
    store().undo();
    expect(store().costs.find((c) => c.id === c1)!.location).toEqual({ kind: 'stop', stopId: a });
  });

  it('bulkSetLocation is a no-op (no new array, undo step or dirty flag) when nothing changes', () => {
    const a = store().addStop({ label: 'A' })!;
    const c1 = addCost('1');
    const c2 = addCost('2', { location: { kind: 'stop', stopId: a } });
    store().markClean();
    const before = store().costs;
    const canUndo = store().canUndo;

    store().bulkSetLocation([c1], undefined);
    store().bulkSetLocation([c2], { kind: 'stop', stopId: a });
    store().bulkSetLocation([], { kind: 'trip' });
    expect(store().costs).toBe(before);
    expect(store().canUndo).toBe(canUndo);
    expect(store().isDirty).toBe(false);

    store().bulkSetLocation([c1, c2], { kind: 'stop', stopId: a });
    expect(store().costs).not.toBe(before);
    expect(store().costs[1]).toBe(before[1]);
    const after = store().costs;
    store().bulkSetLocation([c1, c2], { kind: 'stop', stopId: a });
    expect(store().costs).toBe(after);
  });

  it('duplicateCost keeps location and date', () => {
    const a = store().addStop({ label: 'A' })!;
    const id = addCost('x', { location: { kind: 'stop', stopId: a }, date: '2026-05-02' });
    store().duplicateCost(id);
    expect(store().costs).toHaveLength(2);
    expect(store().costs[1]).toMatchObject({ location: { kind: 'stop', stopId: a }, date: '2026-05-02' });
    expect(store().costs[1]!.id).not.toBe(id);
  });
});

describe('snapshots and persistence', () => {
  it('getSnapshot includes stops and resetTrip clears them', () => {
    store().addStop({ label: 'A' });
    expect(store().getSnapshot().stops).toHaveLength(1);
    store().resetTrip();
    expect(store().stops).toEqual([]);
  });

  it('loading a trip without stops clears previous stops', () => {
    store().addStop({ label: 'A' });
    store().loadSnapshot(oldSnapshot());
    expect(store().stops).toEqual([]);
    expect(store().isDirty).toBe(false);
  });

  it('loadSnapshot normalizes stops and drops dangling links', () => {
    const snap = oldSnapshot();
    snap.stops = [{ id: 's1', label: ' Paris ' }, { id: 's1', label: 'dup' }, { id: 's2', label: '' }];
    snap.costs = [{ ...snap.costs[0]!, location: { kind: 'stop', stopId: 's2' } }];
    store().loadSnapshot(snap);
    expect(store().stops).toEqual([{ id: 's1', label: 'Paris' }]);
    expect('location' in store().costs[0]!).toBe(false);
    expect(store().isDirty).toBe(false);
  });

  it('an old snapshot loads clean and stays clean after an undo-free edit round trip', () => {
    store().loadSnapshot(oldSnapshot());
    expect(store().isDirty).toBe(false);
    const id = store().addStop({ label: 'A' })!;
    expect(store().isDirty).toBe(true);
    store().removeStop(id);
    expect(store().isDirty).toBe(false);
  });

  it('stops and links survive save, load, undo and redo', async () => {
    const a = store().addStop({ label: 'A', arriveDate: '2026-05-01' })!;
    const b = store().addStop({ label: 'B' })!;
    const costId = addCost('x', { location: { kind: 'leg', fromStopId: a, toStopId: b }, date: '2026-05-03' });
    const snapshot = store().getSnapshot();
    expect((await useSaveSlotStore.getState().saveToSlot(0, snapshot)).ok).toBe(true);
    store().resetTrip();
    const loaded = useSaveSlotStore.getState().loadFromSlot(0)!;
    store().loadSnapshot(loaded);
    expect(store().stops.map((s) => s.id)).toEqual([a, b]);
    expect(store().costs.find((c) => c.id === costId)).toMatchObject({ location: { kind: 'leg', fromStopId: a, toStopId: b }, date: '2026-05-03' });
    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, store().getSnapshot(), store().isDirty)).toEqual({ type: 'saved', slotIndex: 0 });

    store().reorderStops([b, a]);
    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, store().getSnapshot(), store().isDirty).type).toBe('unsaved-changes');
    store().undo();
    expect(store().stops.map((s) => s.id)).toEqual([a, b]);
    expect(store().isDirty).toBe(false);
    store().redo();
    expect(store().stops.map((s) => s.id)).toEqual([b, a]);
    expect(store().isDirty).toBe(true);
  });

  it('saved copies keep stops and links', async () => {
    const a = store().addStop({ label: 'A' })!;
    addCost('x', { location: { kind: 'stop', stopId: a } });
    const result = await useSaveSlotStore.getState().saveCopyToSlot(1, store().getSnapshot(), []);
    expect(result.ok).toBe(true);
    const data = useSaveSlotStore.getState().slots[1]!.data;
    expect(data.stops).toEqual([{ id: a, label: 'A' }]);
    expect(data.costs[0]!.location).toEqual({ kind: 'stop', stopId: a });
  });

  it('keeps SAVE_SLOT_SCHEMA_VERSION at 2 and accepts slots without stops', () => {
    expect(SAVE_SLOT_SCHEMA_VERSION).toBe(2);
    const old = oldSnapshot();
    const normalized = normalizePersistedSaveSlotState({
      slots: [{ id: 'slot-0', origin: 'local', sortOrder: 0, slotIndex: 0, schemaVersion: 1, label: 'Slot 1', tripId: old.tripId, tripName: old.tripName, savedAt: '2026-01-01T00:00:00.000Z', coupleCount: 0, costCount: 1, targetCurrency: 'USD', data: old }, null, null],
    });
    const slot = normalized.slots[0]!;
    expect(slot).not.toBeNull();
    expect(slot.savedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(slot.data.stops).toEqual([]);
    // The rewrite is idempotent and the live trip reads as saved, not as unsaved changes.
    const again = normalizePersistedSaveSlotState({ slots: normalized.slots });
    expect(JSON.stringify(again.slots[0]!.data)).toBe(JSON.stringify(slot.data));
    store().loadSnapshot(old);
    expect(getTripSaveStatus(normalized.slots, store().getSnapshot(), false)).toEqual({ type: 'saved', slotIndex: 0 });
    expect(getTripSaveStatus([old as never, null, null].map((_, i) => (i === 0 ? { ...slot, data: old } : null)), store().getSnapshot(), false)).toEqual({ type: 'saved', slotIndex: 0 });
  });

  it('drops dangling links from persisted slots', () => {
    const snap = oldSnapshot();
    snap.stops = [{ id: 's1', label: 'A' }];
    snap.costs = [{ ...snap.costs[0]!, location: { kind: 'stop', stopId: 'gone' }, date: '2026-99-01' }];
    const normalized = normalizePersistedSaveSlotState({
      slots: [{ id: 'slot-0', origin: 'local', sortOrder: 0, slotIndex: 0, schemaVersion: 1, label: 'Slot 1', tripId: snap.tripId, tripName: snap.tripName, savedAt: '', coupleCount: 0, costCount: 1, targetCurrency: 'USD', data: snap }],
    });
    expect(normalized.slots[0]!.data.costs[0]).not.toHaveProperty('location');
    expect(normalized.slots[0]!.data.costs[0]).not.toHaveProperty('date');
  });

  it('key order does not matter for comparing snapshots with and without stops', () => {
    const live = { ...oldSnapshot(), stops: [] };
    const slots = [{ id: 'slot-0', origin: 'local' as const, sortOrder: 0, slotIndex: 0, schemaVersion: 1, label: 'Slot 1', tripId: live.tripId, tripName: live.tripName, savedAt: '', coupleCount: 0, costCount: 1, targetCurrency: 'USD', data: oldSnapshot() }, null, null];
    expect(getTripSaveStatus(slots, live, false)).toEqual({ type: 'saved', slotIndex: 0 });
  });

  it('rehydrates persisted trip data, normalizing stops and links', async () => {
    resetCoordinatedStoreSession('trip');
    localStorage.setItem(
      'travel-toolkit-trip-data',
      JSON.stringify({
        state: {
          ...oldSnapshot(),
          stops: [{ id: 's1', label: 'A' }, { bogus: true }],
          costs: [{ ...oldSnapshot().costs[0], location: { kind: 'stop', stopId: 's1' } }, { ...oldSnapshot().costs[0], id: 'c2', location: { kind: 'stop', stopId: 'gone' } }],
        },
        version: 0,
      })
    );
    await useTripStore.persist.rehydrate();
    expect(store().stops).toEqual([{ id: 's1', label: 'A' }]);
    expect(store().costs[0]!.location).toEqual({ kind: 'stop', stopId: 's1' });
    expect('location' in store().costs[1]!).toBe(false);
    expect(store().isDirty).toBe(false);
  });

  it('rehydrates old persisted data without stops', async () => {
    resetCoordinatedStoreSession('trip');
    localStorage.setItem('travel-toolkit-trip-data', JSON.stringify({ state: oldSnapshot(), version: 0 }));
    await useTripStore.persist.rehydrate();
    expect(store().stops).toEqual([]);
    expect(store().isDirty).toBe(false);
  });

  it('persists stops through partialize', async () => {
    resetCoordinatedStoreSession('trip');
    await useTripStore.persist.rehydrate();
    expect(JSON.parse(localStorage.getItem('travel-toolkit-trip-data')!).state.stops).toEqual([]);
    store().addStop({ label: 'A' });
    await vi.waitFor(() => expect(getPersistDurabilitySnapshot(), JSON.stringify(useToastStore.getState().toasts)).toBe('0:0'));
    await vi.waitFor(() => {
      const saved = JSON.parse(localStorage.getItem('travel-toolkit-trip-data')!);
      expect(saved.state.stops).toHaveLength(1);
    });
  });
});

describe('hasUnsavedWork with stops', () => {
  it('counts a trip with only stops as unsaved work', () => {
    const snap = { couples: [], costs: [], nonPayingTravellers: [], stops: [{ id: 'a', label: 'A' }] };
    expect(hasUnsavedWork({ type: 'not-saved', hasUnsavedChanges: false }, snap, false)).toBe(true);
    expect(hasUnsavedWork({ type: 'not-saved', hasUnsavedChanges: false }, { ...snap, stops: [] }, false)).toBe(false);
    expect(hasUnsavedWork({ type: 'not-saved', hasUnsavedChanges: false }, { couples: [], costs: [], nonPayingTravellers: [] }, false)).toBe(false);
  });
});
