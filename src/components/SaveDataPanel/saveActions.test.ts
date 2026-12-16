/// <reference types="vitest" />

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearImportedTripGuard, getImportedTripGuard, guardTokenOf, markImportedTripMatchesSlot, shouldConfirmFirstSave } from '@/store/importedTripGuard';
import { useSaveSlotStore } from '@/store/saveSlotStore';
import { slotStateEnvelope } from '@/store/saveSlotStore';
import { storageKey } from '@/store/persist/keys';
import { whenStoresHydrated } from '@/store/persist/hydration';
import { withoutPersistWrite } from '@/store/persist/versionedStorage';
import { useToastStore } from '@/store/toastStore';
import { useTripStore } from '@/store/tripStore';
import type { TripSnapshot } from '@/store/types';
import { editSaveSlot, quickSaveActiveTrip, saveActiveTripToSlot, saveCopy } from './saveActions';

const live: TripSnapshot = {
  tripId: '111111',
  tripName: 'Live trip',
  globalMarkup: 0,
  couples: [],
  nonPayingTravellers: [],
  costs: [],
  exchangeRates: [],
  region: 'Europe',
  targetCurrency: 'EUR',
  meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null },
};
const other: TripSnapshot = { ...live, tripId: '222222', tripName: 'Other trip' };

const toasts = () => useToastStore.getState().toasts;
const slots = () => useSaveSlotStore.getState().slots;

async function seedSlot(index: number, snapshot: TripSnapshot) {
  const result = await useSaveSlotStore.getState().saveToSlot(index, snapshot);
  if (!result.ok) throw new Error(`Could not seed coordinated slots: ${result.reason}`);
}

describe('saveActions', () => {
  beforeEach(async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } });
    localStorage.removeItem(storageKey('trip'));
    localStorage.removeItem(storageKey('saveSlots'));
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    await whenStoresHydrated();
    clearImportedTripGuard();
    const resetState = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    const resetEnvelope = slotStateEnvelope(resetState);
    withoutPersistWrite(storageKey('saveSlots'), resetEnvelope, () => useSaveSlotStore.setState(resetState));
    useTripStore.getState().loadSnapshot(live);
    useTripStore.getState().markClean();
    useTripStore.setState({ dateDraftError: '' });
    useToastStore.getState().clearToasts();
  });
  afterEach(() => vi.unstubAllGlobals());

  describe('quickSaveActiveTrip', () => {
    it('reports no-home without writing when the trip has no slot', async () => {
      expect(await quickSaveActiveTrip()).toEqual({ type: 'no-home' });
      expect(slots()).toEqual([null, null, null]);
    });

    it('blocks on an invalid date draft with the existing warning', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      useTripStore.setState({ dateDraftError: 'End date must be on or after the start date.' });

      expect(await quickSaveActiveTrip()).toEqual({ type: 'blocked' });
      expect(slots()[0]?.tripName).toBe('Older');
      expect(toasts().map((toast) => toast.title)).toEqual(['Trip dates need attention']);
    });

    it('does not write when the home slot already matches', async () => {
      await seedSlot(1, live);
      const before = slots();

      expect(await quickSaveActiveTrip()).toEqual({ type: 'already-saved', slotIndex: 1 });
      expect(slots()).toBe(before);
      expect(toasts()[0]).toMatchObject({ title: 'No changes to save', message: 'Already saved to Slot 2.' });
    });

    it.each(['trip', 'slots'] as const)('does not report already saved when %s changes while durability is checked', async (changed) => {
      await seedSlot(1, live);
      let release!: () => void;
      let started!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const entered = new Promise<void>((resolve) => { started = resolve; });
      vi.stubGlobal('navigator', { locks: { request: async (name: string, _opts: unknown, run: () => unknown) => {
        if (name.endsWith('travel-toolkit-save-slots')) { started(); await gate; }
        return run();
      } } });

      const pending = quickSaveActiveTrip();
      await entered;
      if (changed === 'trip') useTripStore.getState().setTripName('Edited during verification');
      else useSaveSlotStore.setState({ labels: ['Slot 1', 'Changed label', 'Slot 3'] });
      release();

      await expect(pending).resolves.toEqual({ type: 'failed', reason: 'conflict' });
      expect(toasts().some((toast) => toast.type === 'success')).toBe(false);
    });

    it('saves to the home slot, marks the trip clean and offers Undo', async () => {
      await seedSlot(1, { ...live, tripName: 'Older' });
      useTripStore.getState().setTripName('Live trip, edited');

      expect(await quickSaveActiveTrip()).toEqual({ type: 'saved', slotIndex: 1 });
      expect(slots()[1]?.tripName).toBe('Live trip, edited');
      expect(useTripStore.getState().isDirty).toBe(false);
      const [toast] = toasts();
      expect(toast).toMatchObject({ title: 'Trip saved', message: 'Saved to Slot 2.', action: { label: 'Undo' } });

      toast!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(slots()[1]?.tripName).toBe('Older');
      // The edits exist only in the live trip again, so the unsaved-changes guard must see them.
      expect(useTripStore.getState().isDirty).toBe(true);
    });

    it('leaves a trip that was clean before the save clean after Undo', async () => {
      await seedSlot(1, { ...live, tripName: 'Older' });
      expect(useTripStore.getState().isDirty).toBe(false);

      expect(await quickSaveActiveTrip()).toEqual({ type: 'saved', slotIndex: 1 });
      toasts()[0]!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(slots()[1]?.tripName).toBe('Older');
      expect(useTripStore.getState().isDirty).toBe(false);
    });

    it('keeps the trip clean when the Undo is refused because the slots changed since', async () => {
      await seedSlot(1, { ...live, tripName: 'Older' });
      useTripStore.getState().setTripName('Live trip, edited');
      await quickSaveActiveTrip();
      const [toast] = toasts();
      await editSaveSlot('rename', 2, undefined, 'Later');

      toast!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(slots()[1]?.tripName).toBe('Live trip, edited');
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(toasts().map((item) => item.title)).toContain('Could not undo');
    });

    it('stays quiet when asked not to notify', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      expect(await quickSaveActiveTrip({ notify: false })).toEqual({ type: 'saved', slotIndex: 0 });
      expect(toasts()).toHaveLength(0);
    });

    it('asks for confirmation once after an import matched the home slot, then clears the guard', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));

      expect(await quickSaveActiveTrip()).toEqual({ type: 'needs-confirm', slotIndex: 0 });
      expect(slots()[0]?.tripName).toBe('Older');

      expect(await quickSaveActiveTrip({ confirmed: true })).toEqual({ type: 'saved', slotIndex: 0 });
      expect(slots()[0]?.tripName).toBe('Live trip');
      expect(shouldConfirmFirstSave(guardTokenOf(live))).toBe(false);
    });

    it('the import guard triggers on a uuid match only', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(live.tripId);
      expect(await quickSaveActiveTrip()).toEqual({ type: 'saved', slotIndex: 0 });
    });

    it('asks again after Undo of a confirmed save over the slot an import matched', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));
      await quickSaveActiveTrip({ confirmed: true });

      toasts()[0]!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(slots()[0]?.tripName).toBe('Older');
      expect(shouldConfirmFirstSave(guardTokenOf(live))).toBe(true);
      expect(await quickSaveActiveTrip()).toEqual({ type: 'needs-confirm', slotIndex: 0 });
      expect(slots()[0]?.tripName).toBe('Older');
    });

    it('does not bring the import guard back when the trip identity changed before Undo', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));
      await quickSaveActiveTrip({ confirmed: true });
      const [toast] = toasts();
      // Same ID, new identity (e.g. reloaded): the restored guard must not outlive the change.
      useTripStore.getState().loadSnapshot({ ...live, tripName: 'Reloaded' });

      toast!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(slots()[0]?.tripName).toBe('Older');
      expect(shouldConfirmFirstSave(guardTokenOf(live))).toBe(false);
    });

    it('does not create an import guard on Undo when none was set', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      await quickSaveActiveTrip();

      toasts()[0]!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(shouldConfirmFirstSave(guardTokenOf(live))).toBe(false);
    });

    it('keeps watching trip identity after the guard comes back with Undo', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));
      await quickSaveActiveTrip({ confirmed: true });
      toasts()[0]!.action!.onAction();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(shouldConfirmFirstSave(guardTokenOf(live))).toBe(true);

      useTripStore.getState().resetTrip();

      expect(getImportedTripGuard()).toBeNull();
    });
  });

  describe('saveActiveTripToSlot', () => {
    it('refuses without writing or toasting when another slot holds the trip', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });

      expect(await saveActiveTripToSlot(2)).toEqual({ type: 'duplicate', slotIndex: 0 });
      expect(slots()[2]).toBeNull();
      expect(toasts()).toHaveLength(0);
    });

    it('saves, marks clean and clears the import guard', async () => {
      useTripStore.getState().setTripName('Edited');
      markImportedTripMatchesSlot(guardTokenOf(useTripStore.getState().getSnapshot()));

      expect(await saveActiveTripToSlot(2)).toEqual({ type: 'saved', slotIndex: 2 });
      expect(slots()[2]?.tripName).toBe('Edited');
      expect(useTripStore.getState().isDirty).toBe(false);
      expect(shouldConfirmFirstSave(live.tripId)).toBe(false);
    });

    it('keeps the slot envelope and in-memory slot unchanged until the lock confirms the write', async () => {
      useTripStore.getState().setTripName('Edited');
      const before = localStorage.getItem('travel-toolkit-save-slots');
      let release!: () => void;
      let started!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const entered = new Promise<void>((resolve) => { started = resolve; });
      vi.stubGlobal('navigator', { locks: { request: async (name: string, _opts: unknown, run: () => unknown) => {
        if (name.endsWith('travel-toolkit-save-slots')) { started(); await gate; }
        return run();
      } } });

      const pending = saveActiveTripToSlot(2);
      await entered;
      expect(slots()[2]).toBeNull();
      expect(localStorage.getItem('travel-toolkit-save-slots')).toBe(before);
      release();
      await expect(pending).resolves.toEqual({ type: 'saved', slotIndex: 2 });
      expect(slots()[2]?.tripName).toBe('Edited');
    });

    it('preserves the live trip and protected bytes when Web Locks rejects the write', async () => {
      useTripStore.getState().setTripName('Edited while coordination is unavailable');
      const before = localStorage.getItem('travel-toolkit-save-slots');
      vi.stubGlobal('navigator', { locks: { request: vi.fn().mockRejectedValue(new Error('lock unavailable')) } });

      await expect(saveActiveTripToSlot(2)).resolves.toEqual({ type: 'failed', reason: 'unavailable' });

      expect(slots()[2]).toBeNull();
      expect(localStorage.getItem('travel-toolkit-save-slots')).toBe(before);
      expect(useTripStore.getState().tripName).toBe('Edited while coordination is unavailable');
      expect(useTripStore.getState().isDirty).toBe(true);
    });
  });

  describe('saveCopy', () => {
    it('writes a copy with a new ID that avoids the live trip and leaves the live trip and home slot alone', async () => {
      await seedSlot(0, live);
      const home = slots()[0];
      useTripStore.getState().setTripName('Unsaved edit');

      const result = await saveCopy(other, 1);

      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      expect([live.tripId, other.tripId]).not.toContain(result.tripId);
      expect(slots()[1]).toMatchObject({ tripId: result.tripId, tripName: 'Other trip (copy)' });
      expect(slots()[0]).toBe(home);
      expect(useTripStore.getState().tripName).toBe('Unsaved edit');
      expect(useTripStore.getState().isDirty).toBe(true);
    });
  });

  describe('durability checks', () => {
    it.each([
      ['cleared', () => localStorage.removeItem('travel-toolkit-save-slots')],
      ['mismatched', () => localStorage.setItem('travel-toolkit-save-slots', '{"version":1,"state":{"slots":[],"labels":[]}}')],
      ['blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
          if (key === 'travel-toolkit-save-slots') throw new DOMException('blocked', 'SecurityError');
          return null;
        });
      }],
    ])('fails instead of reporting already saved when durable storage is %s', async (_state, alterStorage) => {
      await seedSlot(0, live);
      const originalEnvelope = localStorage.getItem('travel-toolkit-save-slots');
      alterStorage();
      const result = await quickSaveActiveTrip();
      vi.restoreAllMocks();
      if (originalEnvelope === null) localStorage.removeItem('travel-toolkit-save-slots');
      else localStorage.setItem('travel-toolkit-save-slots', originalEnvelope);

      expect(result).toMatchObject({ type: 'failed' });
      expect(toasts().some((toast) => toast.type === 'success')).toBe(false);
    });
  });

  describe('editSaveSlot', () => {
    it.each(['clear', 'swap', 'rename', 'rename-trip'] as const)(
      'returns conflict and unavailable for %s without mutating state or pushing duplicate toasts',
      async (edit) => {
        await seedSlot(0, live);
        await seedSlot(1, other);
        const beforeSlots = slots();
        const beforeRaw = localStorage.getItem(storageKey('saveSlots'));
        const args: [number, number?, string?] = edit === 'swap' ? [0, 1]
          : edit === 'rename' ? [0, undefined, 'Renamed']
            : edit === 'rename-trip' ? [0, undefined, 'Renamed trip']
              : [0];

        localStorage.setItem(storageKey('saveSlots'), `${beforeRaw} `);
        const conflict = await editSaveSlot(edit, ...args);
        expect(conflict).toEqual({ ok: false, reason: 'conflict' });
        expect(slots()).toBe(beforeSlots);
        expect(toasts()).toHaveLength(0);

        localStorage.setItem(storageKey('saveSlots'), beforeRaw!);
        vi.stubGlobal('navigator', { locks: { request: vi.fn().mockRejectedValue(new Error('lock unavailable')) } });
        const unavailable = await editSaveSlot(edit, ...args);
        expect(unavailable).toEqual({ ok: false, reason: 'unavailable' });
        expect(slots()).toBe(beforeSlots);
        expect(localStorage.getItem(storageKey('saveSlots'))).toBe(beforeRaw);
        expect(toasts()).toHaveLength(0);
      }
    );
  });
});
