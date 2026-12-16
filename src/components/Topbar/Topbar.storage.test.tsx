/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Topbar from '@/components/Topbar';
import ToastViewport from '@/components/ToastViewport';
import { useSaveSlotStore } from '@/store/saveSlotStore';
import { useToastStore } from '@/store/toastStore';
import { useTripStore } from '@/store/tripStore';
import type { TripSnapshot } from '@/store/types';
import { withoutPersistWrite } from '@/store/persist/versionedStorage';
import { storageKey } from '@/store/persist/keys';
import { slotStateEnvelope } from '@/store/saveSlotStore';
import { saveActiveTripToSlot } from '@/components/SaveDataPanel/saveActions';
import { whenStoresHydrated } from '@/store/persist/hydration';

const trip: TripSnapshot = {
  tripId: '123456', tripName: 'Current trip', globalMarkup: 0, couples: [], nonPayingTravellers: [],
  costs: [], exchangeRates: [], region: 'Europe', targetCurrency: 'USD',
};

async function prepareRelatedSlot() {
  localStorage.removeItem(storageKey('trip'));
  localStorage.removeItem(storageKey('saveSlots'));
  await useTripStore.persist.rehydrate();
  await useSaveSlotStore.persist.rehydrate();
  await whenStoresHydrated();
  const reset = { slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] };
  withoutPersistWrite(storageKey('saveSlots'), slotStateEnvelope(reset), () => useSaveSlotStore.setState(reset));
  useTripStore.getState().loadSnapshot(trip);
  useTripStore.getState().markClean();
  await saveActiveTripToSlot(0);
  useTripStore.getState().markClean();
  useTripStore.getState().setTripName('Edited trip');
  useToastStore.getState().clearToasts();
}

function openSaveBeforeNewTrip() {
  fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Update Save & Start Fresh' }));
}

describe('Topbar storage failures', () => {
  beforeEach(async () => {
    await prepareRelatedSlot();
  });

  it('preserves the live trip on adapter failure and retries before resetting', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, 'setItem');
    write.mockImplementation(function (this: Storage, key, value) {
      if (key === 'travel-toolkit-save-slots') throw new DOMException('blocked', 'SecurityError');
      return originalSetItem.call(this, key, value);
    });
    try {
      render(<><ToastViewport /><Topbar /></>);
      openSaveBeforeNewTrip();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument());
      expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Current trip');
      expect(useTripStore.getState().tripName).toBe('Edited trip');
      expect(useTripStore.getState().isDirty).toBe(true);
      expect(useToastStore.getState().toasts.some((toast) => toast.action?.label === 'Undo')).toBe(false);

      write.mockRestore();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Edited trip'));
      expect(useTripStore.getState().tripName).not.toBe('Edited trip');
    } finally {
      write.mockRestore();
    }
  });

  it('invalidates the adapter retry after cancel and reopening the same decision', async () => {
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
      render(<><ToastViewport /><Topbar /></>);
      openSaveBeforeNewTrip();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument());
      const retry = useToastStore.getState().toasts.at(-1)!.action!.onAction;
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
      act(() => retry());
      expect(attempts).toBe(1);
      expect(useTripStore.getState().tripName).toBe('Edited trip');
      expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Current trip');
    } finally {
      write.mockRestore();
    }
  });
});
