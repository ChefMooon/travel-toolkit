/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearImportedTripGuard, guardTokenOf, markImportedTripMatchesSlot } from '@/store/importedTripGuard';
import { slotStateEnvelope, useSaveSlotStore } from '@/store/saveSlotStore';
import { storageKey } from '@/store/persist/keys';
import { whenStoresHydrated } from '@/store/persist/hydration';
import { withoutPersistWrite } from '@/store/persist/versionedStorage';
import { useToastStore } from '@/store/toastStore';
import { useTripStore } from '@/store/tripStore';
import type { TripSnapshot } from '@/store/types';
import SaveSplitButton from './SaveSplitButton';
import ToastViewport from '@/components/ToastViewport';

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

const toasts = () => useToastStore.getState().toasts;
const slots = () => useSaveSlotStore.getState().slots;
const mainButton = () => within(screen.getByRole('group', { name: 'Save slots' })).getAllByRole('button')[0]!;
const chevron = () => screen.getByRole('button', { name: 'Open save slots' });
const dots = () => document.querySelectorAll('.save-split-dot');

async function seedSlot(slotIndex: number, snapshot: TripSnapshot) {
  const result = await useSaveSlotStore.getState().saveToSlot(slotIndex, snapshot);
  if (!result.ok) throw new Error(`Could not seed the slot fixture: ${result.reason}`);
}

function renderButton(panelOpen = false) {
  const onOpenPanel = vi.fn();
  const view = render(<SaveSplitButton panelOpen={panelOpen} onOpenPanel={onOpenPanel} />);
  return { onOpenPanel, ...view };
}

describe('SaveSplitButton', () => {
  beforeEach(async () => {
    localStorage.removeItem(storageKey('trip'));
    localStorage.removeItem(storageKey('saveSlots'));
    await useTripStore.persist.rehydrate();
    await useSaveSlotStore.persist.rehydrate();
    await whenStoresHydrated();
    clearImportedTripGuard();
    const reset = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
    withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(reset), () => useSaveSlotStore.setState(reset));
    useTripStore.getState().loadSnapshot(live);
    useTripStore.getState().markClean();
    useTripStore.setState({ dateDraftError: '' });
    useToastStore.getState().clearToasts();
  });

  describe('with a home slot', () => {
    it('reports failure when an in-memory home slot is missing from durable storage', async () => {
      await seedSlot(1, live);
      const durable = localStorage.getItem('travel-toolkit-save-slots');
      localStorage.removeItem('travel-toolkit-save-slots');
      render(<ToastViewport />);
      renderButton();

      fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 2' }));

      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(slots()[1]?.tripName).toBe('Live trip');
      expect(toasts().some((toast) => toast.type === 'success')).toBe(false);
      expect(toasts().at(-1)).toMatchObject({ type: 'error', title: 'Could not save trip' });
      if (durable !== null) localStorage.setItem('travel-toolkit-save-slots', durable);
    });

    it('reports an adapter failure and retries quick save without undoing or cleaning the trip', async () => {
      await seedSlot(1, { ...live, tripName: 'Older version' });
      act(() => useTripStore.getState().setTripName('Edited live trip'));
      const originalSetItem = Storage.prototype.setItem;
      const write = vi.spyOn(Storage.prototype, 'setItem');
      write.mockImplementation(function (this: Storage, key, value) {
        if (key === 'travel-toolkit-save-slots') throw new DOMException('blocked', 'SecurityError');
        return originalSetItem.call(this, key, value);
      });
      try {
        render(<ToastViewport />);
        renderButton();
        fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 2' }));
        expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
        expect(slots()[1]?.tripName).toBe('Older version');
        expect(useTripStore.getState().isDirty).toBe(true);
        expect(toasts().at(-1)).toMatchObject({ type: 'error', title: 'Could not save trip' });
        expect(toasts().some((toast) => toast.action?.label === 'Undo')).toBe(false);

        write.mockRestore();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() => expect(slots()[1]?.tripName).toBe('Edited live trip'));
      } finally {
        write.mockRestore();
      }
    });

    it('does not let a quick-save retry overwrite newer edits', async () => {
      await seedSlot(1, { ...live, tripName: 'Older version' });
      act(() => useTripStore.getState().setTripName('First edit'));
      const originalSetItem = Storage.prototype.setItem;
      const write = vi.spyOn(Storage.prototype, 'setItem');
      let attempts = 0;
      write.mockImplementation(function (this: Storage, key, value) {
        if (key === 'travel-toolkit-save-slots') {
          attempts += 1;
          throw new DOMException('blocked', 'SecurityError');
        }
        return originalSetItem.call(this, key, value);
      });
      try {
        render(<ToastViewport />);
        renderButton();
        fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 2' }));
        await screen.findByRole('button', { name: 'Retry' });
        const staleRetry = toasts().at(-1)!.action!.onAction;
        act(() => useTripStore.getState().setTripName('Newer edit'));
        act(() => staleRetry());
        expect(attempts).toBe(1);
        expect(slots()[1]?.tripName).toBe('Older version');
        expect(useTripStore.getState().tripName).toBe('Newer edit');
      } finally {
        write.mockRestore();
      }
    });

    it('quick-saves in one click with an Undo toast, clears the dot, and Undo brings it back', async () => {
      await seedSlot(1, { ...live, tripName: 'Older' });
      act(() => useTripStore.getState().setTripName('Live trip, edited'));
      const { onOpenPanel } = renderButton();

      const main = screen.getByRole('button', { name: 'Save to Slot 2' });
      expect(main).toBe(mainButton());
      expect(main).toHaveTextContent('Save');
      expect(main).toHaveAccessibleDescription(expect.stringContaining('Unsaved changes'));
      expect(dots()).toHaveLength(1);

      fireEvent.click(main);
      await waitFor(() => expect(slots()[1]?.tripName).toBe('Live trip, edited'));

      expect(slots()[1]?.tripName).toBe('Live trip, edited');
      expect(onOpenPanel).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const [toast] = toasts();
      expect(toast).toMatchObject({ title: 'Trip saved', message: 'Saved to Slot 2.', action: { label: 'Undo' } });
      expect(dots()).toHaveLength(0);
      expect(main).not.toHaveAccessibleDescription(expect.stringContaining('Unsaved changes'));

      act(() => toast!.action!.onAction());
      await waitFor(() => expect(slots()[1]?.tripName).toBe('Older'));

      expect(slots()[1]?.tripName).toBe('Older');
      expect(useTripStore.getState().isDirty).toBe(true);
      expect(dots()).toHaveLength(1);
      expect(onOpenPanel).not.toHaveBeenCalled();
    });

    it('says the trip is already saved without writing when nothing changed', async () => {
      await seedSlot(0, live);
      const before = slots();
      renderButton();

      const main = screen.getByRole('button', { name: 'Save to Slot 1' });
      expect(main).not.toBeDisabled();
      expect(main).not.toHaveAttribute('aria-disabled');
      expect(dots()).toHaveLength(0);

      fireEvent.click(main);
      await waitFor(() => expect(toasts()).toHaveLength(1));

      expect(slots()).toBe(before);
      expect(toasts()).toHaveLength(1);
      expect(toasts()[0]).toMatchObject({ title: 'No changes to save', message: 'Already saved to Slot 1.' });
    });

    it('shows one dot when the live trip differs from its slot even though nothing is dirty', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      expect(useTripStore.getState().isDirty).toBe(false);
      renderButton();

      expect(dots()).toHaveLength(1);
      expect(screen.getAllByText('Unsaved changes')).toHaveLength(1);
    });

    it('uses the custom slot label in the name', async () => {
      const state = useSaveSlotStore.getState();
      const next = { slots: state.slots, labels: ['Slot 1', 'Paris', 'Slot 3'] };
      withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(next), () => useSaveSlotStore.setState(next));
      await seedSlot(1, live);
      renderButton();

      expect(screen.getByRole('button', { name: 'Save to Paris' })).toBeInTheDocument();
    });

    it('asks once before the first save over the slot an import matched, and again after Undo', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));
      renderButton();

      fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 1' }));
      const dialog = await screen.findByRole('dialog', { name: 'Overwrite Slot 1 with the imported trip?' });
      expect(slots()[0]?.tripName).toBe('Older');

      fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
      await waitFor(() => expect(slots()[0]?.tripName).toBe('Live trip'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(slots()[0]?.tripName).toBe('Live trip');
      const [toast] = toasts();
      expect(toast).toMatchObject({ title: 'Trip saved', action: { label: 'Undo' } });

      act(() => toast!.action!.onAction());
      await waitFor(() => expect(slots()[0]?.tripName).toBe('Older'));
      expect(slots()[0]?.tripName).toBe('Older');

      fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 1' }));
      expect(await screen.findByRole('dialog', { name: 'Overwrite Slot 1 with the imported trip?' })).toBeInTheDocument();
      expect(slots()[0]?.tripName).toBe('Older');
    });

    it('does not write when the import overwrite is cancelled', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      markImportedTripMatchesSlot(guardTokenOf(live));
      renderButton();

      fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 1' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(slots()[0]?.tripName).toBe('Older');
      expect(toasts()).toHaveLength(0);
    });
  });

  describe('without a home slot', () => {
    it('opens the panel to pick a slot', () => {
      act(() => useTripStore.getState().setTripName('Unsaved'));
      const { onOpenPanel } = renderButton();

      const main = screen.getByRole('button', { name: 'Save to a slot…' });
      expect(main).toHaveTextContent('Save…');
      expect(dots()).toHaveLength(1);

      fireEvent.click(main);

      expect(onOpenPanel).toHaveBeenCalledWith('pick');
      expect(slots()).toEqual([null, null, null]);
      expect(toasts()).toHaveLength(0);
    });

    it('shows no dot for a pristine new trip', () => {
      act(() => useTripStore.getState().resetTrip());
      renderButton();

      expect(dots()).toHaveLength(0);
      expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    });

    it('does not show a failed-save retry after the control unmounts', async () => {
      await seedSlot(0, { ...live, tripName: 'Older' });
      act(() => useTripStore.getState().setTripName('Edited'));
      const request = vi.fn().mockRejectedValue(new Error('lock failed'));
      vi.stubGlobal('navigator', { locks: { request } });
      const { onOpenPanel, unmount } = renderButton();
      fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 1' }));
      unmount();
      await vi.waitFor(() => expect(request).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); });
      expect(onOpenPanel).not.toHaveBeenCalled();
      expect(toasts().some((toast) => toast.action?.label === 'Retry')).toBe(false);
    });
  });

  describe('chevron and semantics', () => {
    it('opens the panel to browse and reflects whether it is open', () => {
      const { onOpenPanel, rerender } = renderButton();

      expect(chevron()).toHaveAttribute('aria-haspopup', 'dialog');
      expect(chevron()).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(chevron());
      expect(onOpenPanel).toHaveBeenCalledWith('browse');

      rerender(<SaveSplitButton panelOpen onOpenPanel={onOpenPanel} />);
      expect(chevron()).toHaveAttribute('aria-expanded', 'true');
    });

    it('is a named group of two native buttons, main first, both in the tab order', () => {
      renderButton();

      const buttons = within(screen.getByRole('group', { name: 'Save slots' })).getAllByRole('button');
      expect(buttons).toEqual([mainButton(), chevron()]);
      for (const button of buttons) {
        expect(button).toHaveAttribute('type', 'button');
        expect(button).not.toHaveAttribute('tabindex');
        act(() => button.focus());
        expect(button).toHaveFocus();
      }
    });
  });
});
