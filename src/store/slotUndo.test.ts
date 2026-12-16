import { beforeEach, describe, expect, it } from 'vitest';
import { useSaveSlotStore } from './saveSlotStore';
import { recordSlotUndo, undoSlotChangeCoordinated, type SlotUndoHandle } from './slotUndo';
import { editSlotStateCoordinated } from './saveSlotStore';
import { writeCoordinatedStore } from './persist/createPersistedStore';
import { useToastStore } from './toastStore';
import type { TripSnapshot } from './types';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';
import { slotStateEnvelope } from './saveSlotStore';
import { storageKey } from './persist';
import { withoutPersistWrite } from './persist/versionedStorage';
import { whenStoresHydrated } from './persist/hydration';

const tripA: TripSnapshot = {
  tripId: '111111',
  tripName: 'Trip A',
  globalMarkup: 66,
  couples: [],
  nonPayingTravellers: [],
  costs: [],
  exchangeRates: [],
  region: 'Europe',
  targetCurrency: 'USD',
};
const tripB: TripSnapshot = { ...tripA, tripId: '222222', tripName: 'Trip B' };

async function edit(edit: 'swap' | 'rename' | 'rename-trip', slotIndex: number, otherIndex?: number, value?: string) {
  return editSlotStateCoordinated(edit, { slotIndex, otherIndex, value }, (envelope, guard) => writeCoordinatedStore('saveSlots', envelope, guard));
}

async function undo(handle: SlotUndoHandle) {
  return undoSlotChangeCoordinated(handle, (envelope, guard) => writeCoordinatedStore('saveSlots', envelope, guard));
}

function undoHandle(before: { slots: Array<import('./types').SaveSlot | null>; labels: string[] }): SlotUndoHandle {
  const after = useSaveSlotStore.getState();
  return { before, after: { slots: after.slots, labels: after.labels } };
}

describe('slotUndo', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetCoordinatedStoreSession('saveSlots');
    await whenStoresHydrated();
    await useSaveSlotStore.persist.rehydrate();
    const empty = { slots: [null, null, null], labels: ['Home', 'Work', 'Spare'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(empty), () => useSaveSlotStore.setState(empty));
    useToastStore.getState().clearToasts();
  });

  it('restores a slot after an overwrite', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    const before = useSaveSlotStore.getState().slots[0];

    const prior = useSaveSlotStore.getState();
    await edit('rename-trip', 0, undefined, 'Edited');
    const handle = undoHandle({ slots: prior.slots, labels: prior.labels });
    expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Edited');

    expect(handle).not.toBeNull();
    expect((await undo(handle)).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]).toBe(before);
  });

  it('restores slots and labels after a swap', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    expect((await store.saveToSlot(1, tripB)).ok).toBe(true);
    const { slots: beforeSlots, labels: beforeLabels } = useSaveSlotStore.getState();

    const handleData = useSaveSlotStore.getState();
    await edit('swap', 0, 1);
    const handle = undoHandle({ slots: handleData.slots, labels: handleData.labels });
    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('222222');
    expect(useSaveSlotStore.getState().slots[0]?.label).toBe('Home');

    expect((await undo(handle)).ok).toBe(true);
    const after = useSaveSlotStore.getState();
    expect(after.slots).toBe(beforeSlots);
    expect(after.labels).toBe(beforeLabels);
    expect(after.slots[0]?.tripId).toBe('111111');
    expect(after.slots[0]?.label).toBe('Home');
    expect(after.slots[0]?.slotIndex).toBe(0);
    expect(after.slots[1]?.label).toBe('Work');
  });

  it('restores a move into an empty slot', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);

    const handleData = useSaveSlotStore.getState();
    await edit('swap', 0, 2);
    const handle = undoHandle({ slots: handleData.slots, labels: handleData.labels });
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
    expect(useSaveSlotStore.getState().slots[2]?.label).toBe('Spare');

    expect((await undo(handle)).ok).toBe(true);
    const { slots, labels } = useSaveSlotStore.getState();
    expect(slots[0]?.tripId).toBe('111111');
    expect(slots[0]?.label).toBe('Home');
    expect(slots[2]).toBeNull();
    expect(labels).toEqual(['Home', 'Work', 'Spare']);
  });

  it('returns null when the write fails', () => {
    expect(recordSlotUndo(() => false)).toBeNull();
  });

  it('refuses to undo after a later unrelated write', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    const prior = useSaveSlotStore.getState();
    await edit('rename-trip', 0, undefined, 'Edited');
    const handle = undoHandle({ slots: prior.slots, labels: prior.labels });
    expect((await store.saveToSlot(2, tripB)).ok).toBe(true);
    const current = useSaveSlotStore.getState();

    expect((await undo(handle)).ok).toBe(false);
    expect(useSaveSlotStore.getState().slots).toBe(current.slots);
    expect(useSaveSlotStore.getState().labels).toBe(current.labels);
    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('111111');
  });

  it('refuses to undo after a label-only change', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    const prior = useSaveSlotStore.getState();
    await edit('rename-trip', 0, undefined, 'Edited');
    const handle = undoHandle({ slots: prior.slots, labels: prior.labels });
    await edit('rename', 1, undefined, 'Renamed');

    expect((await undo(handle)).ok).toBe(false);
    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('111111');
  });

  it('rechecks undo state inside the writer and keeps newer edits while waiting', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    const prior = useSaveSlotStore.getState();
    await edit('rename-trip', 0, undefined, 'Edited');
    const handle = undoHandle({ slots: prior.slots, labels: prior.labels });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let writes = 0;
    const undo = undoSlotChangeCoordinated(handle, async (_envelope, guard) => {
      await gate;
      if (!guard()) return { ok: false, reason: 'conflict' };
      writes += 1;
      return { ok: true, value: 'written' };
    });
    await edit('rename', 1, undefined, 'Newer label');
    release();
    expect(await undo).toEqual({ ok: false, reason: 'conflict' });
    expect(writes).toBe(0);
    expect(useSaveSlotStore.getState().labels[1]).toBe('Newer label');
    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('111111');
  });

  it('publishes coordinated undo only after confirmation', async () => {
    const store = useSaveSlotStore.getState();
    expect((await store.saveToSlot(0, tripA)).ok).toBe(true);
    const handle: SlotUndoHandle = {
      before: { slots: [null, null, null], labels: ['Home', 'Work', 'Spare'] },
      after: { slots: useSaveSlotStore.getState().slots, labels: useSaveSlotStore.getState().labels },
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const undo = undoSlotChangeCoordinated(handle, async (_envelope, guard) => {
      await gate;
      return guard() ? { ok: true, value: 'written' } : { ok: false, reason: 'conflict' };
    });
    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('111111');
    release();
    expect(await undo).toEqual({ ok: true, value: 'written' });
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('accepts an unchanged clear edit after the coordinator confirms the no-op envelope', async () => {
    const before = useSaveSlotStore.getState();
    const result = await editSlotStateCoordinated(
      'clear',
      { slotIndex: 0 },
      (envelope, guard) => writeCoordinatedStore('saveSlots', envelope, guard),
    );

    expect(result.ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
    expect(useSaveSlotStore.getState().labels).toEqual(before.labels);
  });
});
