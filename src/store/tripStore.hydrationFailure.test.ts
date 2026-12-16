import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from './toastStore';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';
import { resetVersionedStorageSession, storageKey } from './persist';
import { useTripStore } from './tripStore';

const tripKey = storageKey('trip');

describe('tripStore hydration failure feedback', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetVersionedStorageSession();
    resetCoordinatedStoreSession('trip');
    useToastStore.getState().clearToasts();
    await useTripStore.persist.rehydrate();
    resetCoordinatedStoreSession('trip');
    useToastStore.getState().clearToasts();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('deduplicates the toast when repeated hydration attempts fail', async () => {
    const originalGetItem = Storage.prototype.getItem;
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === tripKey) throw new DOMException('read blocked', 'SecurityError');
      return originalGetItem.call(this, key);
    });
    const pushToast = vi.spyOn(useToastStore.getState(), 'pushToast');

    try {
      await useTripStore.persist.rehydrate();
      expect(pushToast).toHaveBeenCalledTimes(1);
      expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(1);

      await useTripStore.persist.rehydrate();

      expect(pushToast).toHaveBeenCalledTimes(1);
      expect(useToastStore.getState().toasts.filter((toast) => toast.title === 'Could not save trip')).toHaveLength(1);
    } finally {
      getItem.mockRestore();
      pushToast.mockRestore();
    }
  });
});
