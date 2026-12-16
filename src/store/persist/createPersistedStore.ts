import { create } from 'zustand';
import type { Mutate, StoreApi, StateCreator, UseBoundStore } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { reportDataIssues } from '@/lib/dataIssues';
import { registerHydration } from './hydration';
import { registerStoreScope } from './scopes';
import { storageKey } from './keys';
import { consumeSuppressedPersistWrite, createStorageCoordinator, createVersionedStorage } from './versionedStorage';
import type { CoordinatedFailure, CoordinatedResult, PersistedStoreConfig } from './types';
import { beginPersistWrite, finishPersistHydration, finishPersistWrite, recordPersistFailure } from './durability';
import i18n from '@/i18n';
import { useToastStore } from '@/store/toastStore';

type PersistCoordinator = {
  write(value: { state: Record<string, unknown>; version: number }, guard?: () => boolean): Promise<CoordinatedResult<'equal' | 'written'>>;
  remove(guard?: () => boolean): Promise<CoordinatedResult<'equal' | 'written'>>;
  resetSession(): void;
};
const coordinators = new Map<string, PersistCoordinator>();
const notifiedWriteFailures = new Set<string>();
const persistenceFailureToastIds = new Map<string, string>();

/** Reset singleton coordinator baselines between isolated tests. */
export function resetCoordinatedStoreSession(id: string): void {
  coordinators.get(id)?.resetSession();
  notifiedWriteFailures.clear();
  persistenceFailureToastIds.clear();
}

export function resetCoordinatedStoreSessions(): void {
  coordinators.forEach((coordinator) => coordinator.resetSession());
  notifiedWriteFailures.clear();
  persistenceFailureToastIds.clear();
}

function clearFailureToast(id: string): void {
  const toastId = persistenceFailureToastIds.get(id);
  if (toastId) useToastStore.getState().removeToast(toastId);
  persistenceFailureToastIds.delete(id);
}

function persistenceFailureMessage(reason: CoordinatedFailure): string {
  return reason === 'conflict' ? i18n.t('tripSaveConflictMessage')
    : reason === 'unavailable' ? i18n.t('tripSaveUnavailableMessage')
      : i18n.t('tripSaveFailedMessage');
}

function reportWriteOutcome(id: string, result: CoordinatedResult<unknown>): void {
  if (result.ok) {
    notifiedWriteFailures.delete(id);
    clearFailureToast(id);
    return;
  }
  if ((id !== 'trip' && id !== 'saveSlots') || notifiedWriteFailures.has(id)) return;
  notifiedWriteFailures.add(id);
  clearFailureToast(id);
  const message = persistenceFailureMessage(result.reason);
  const toastId = useToastStore.getState().pushToast({ type: 'error', title: i18n.t('tripSaveFailedTitle'), message });
  persistenceFailureToastIds.set(id, toastId);
}

function reportHydrationFailure(id: string, result: CoordinatedResult<unknown>, retry: () => void): void {
  if (notifiedWriteFailures.has(id)) return;
  notifiedWriteFailures.add(id);
  clearFailureToast(id);
  const reason = result.ok ? undefined : result.reason;
  const message = reason ? persistenceFailureMessage(reason) : i18n.t('tripSaveFailedMessage');
  const retryable = reason === 'io' || reason === 'unavailable';
  const toastId = useToastStore.getState().pushToast({
    type: 'error', title: i18n.t('tripSaveFailedTitle'), message,
    ...(retryable ? { action: { label: i18n.t('retry'), onAction: retry } } : {}),
  });
  persistenceFailureToastIds.set(id, toastId);
}

export function createPersistedStore<S, P extends object>(
  config: PersistedStoreConfig<S, P>,
  creator: StateCreator<S, [['zustand/persist', unknown]]>,
): UseBoundStore<Mutate<StoreApi<S>, [['zustand/persist', P]]>> {
  if (config.id !== 'trip' && config.id !== 'saveSlots') {
    const store = create<S>()(persist(creator, {
      name: storageKey(config.id),
      version: config.version,
      partialize: config.partialize,
      storage: createVersionedStorage(config as PersistedStoreConfig<unknown, P>),
      merge: (persisted, current) => {
        const { value, issues } = config.validate(persisted, current as S);
        reportDataIssues(`store:${config.id}`, issues);
        return value;
      },
      onRehydrateStorage: () => {
        config.onBeforeHydrate?.();
        return (state, error) => {
          if (error) console.error(`Unable to hydrate ${config.id}.`, error);
          else if (state) config.onHydrated?.(state);
          config.onHydrateSettled?.();
        };
      },
    }));
    registerHydration(store as unknown as import('./hydration').HydratableStore);
    registerStoreScope(config.id, config.scope);
    return store as UseBoundStore<Mutate<StoreApi<S>, [['zustand/persist', P]]>>;
  }
  let retryHydration = () => undefined;
  const coordinated = createCoordinatedPersistedStore(config, creator, (operation, result) => {
    if (operation === 'hydrate') {
      if (!result.ok && result.fallbackValue !== undefined) recordPersistFailure(config.id);
      else finishPersistHydration(config.id, result.ok);
      if (!result.ok && result.fallbackValue === undefined && (config.id === 'trip' || config.id === 'saveSlots')) {
        reportHydrationFailure(config.id, result, () => retryHydration());
      } else if (result.ok) reportWriteOutcome(config.id, result);
    }
    if (operation === 'write' || operation === 'remove') reportWriteOutcome(config.id, result);
  });
  retryHydration = () => {
    notifiedWriteFailures.delete(config.id);
    void coordinated.store.persist.rehydrate();
  };
  coordinators.set(config.id, coordinated.coordinator as PersistCoordinator);
  return coordinated.store as UseBoundStore<Mutate<StoreApi<S>, [['zustand/persist', P]]>>;
}

export function writeCoordinatedStore(
  id: string,
  value: { state: Record<string, unknown>; version: number },
  guard?: () => boolean,
): Promise<CoordinatedResult<'equal' | 'written'>> {
  const coordinator = coordinators.get(id);
  if (!coordinator) {
    const result = { ok: false, reason: 'unavailable' } as const;
    recordPersistFailure(id);
    reportWriteOutcome(id, result);
    return Promise.resolve(result);
  }
  return coordinator.write(value, guard).then((result) => {
    // Explicit action callers own the recovery toast, including a retry button.
    // Still clear the adapter's dedupe latch after a confirmed retry.
    if (result.ok) reportWriteOutcome(id, result);
    return result;
  });
}

/** Creates the coordinator-backed Zustand adapter used by the protected trip and save-slot stores. */
export function createCoordinatedPersistedStore<S, P extends object>(
  config: PersistedStoreConfig<S, P>,
  creator: StateCreator<S, [['zustand/persist', unknown]]>,
  onResult: (operation: 'hydrate' | 'write' | 'remove', result: CoordinatedResult<unknown>) => void,
) {
  const name = storageKey(config.id);
  const coordinator = createStorageCoordinator(config as PersistedStoreConfig<unknown, P>, name);
  let hydrating = 0;
  let editedDuringHydration = false;
  let hydrationSucceeded = false;
  let localConflict = false;
  let pendingWrites = 0;
  const notify = (operation: 'hydrate' | 'write' | 'remove', result: CoordinatedResult<unknown>) => {
    try { onResult(operation, result); } catch (error) { console.error('Storage result listener failed.', error); }
  };
  const storage: PersistStorage<P> = {
    async getItem() {
      const result = await coordinator.hydrate();
      const conflicted = editedDuringHydration || localConflict;
      const hasFallback = !result.ok && result.fallbackValue !== undefined;
      hydrationSucceeded = (result.ok || hasFallback) && !conflicted;
      notify('hydrate', conflicted ? { ok: false, reason: 'conflict' } : result);
      if (!hydrationSucceeded) return null;
      return result.ok ? result.value : (result.fallbackValue as StorageValue<P> | null | undefined) ?? null;
    },
    setItem(_name, value) {
      if (consumeSuppressedPersistWrite(name, value)) return;
      if (hydrating) {
        editedDuringHydration = true;
        localConflict = true;
        recordPersistFailure(config.id);
        notify('write', { ok: false, reason: 'conflict' });
        return;
      }
      if (localConflict) { recordPersistFailure(config.id); notify('write', { ok: false, reason: 'conflict' }); return; }
      pendingWrites += 1;
      beginPersistWrite(config.id);
      void coordinator.write(value, () => !localConflict && !hydrating).then((result) => {
        pendingWrites -= 1;
        if (!result.ok) localConflict = true;
        finishPersistWrite(config.id, result.ok);
        notify('write', result);
      });
    },
    removeItem() {
      if (hydrating) {
        editedDuringHydration = true;
        localConflict = true;
        recordPersistFailure(config.id);
        notify('remove', { ok: false, reason: 'conflict' });
        return;
      }
      if (localConflict) { recordPersistFailure(config.id); notify('remove', { ok: false, reason: 'conflict' }); return; }
      pendingWrites += 1;
      beginPersistWrite(config.id);
      void coordinator.remove(() => !localConflict && !hydrating).then((result) => {
        pendingWrites -= 1;
        if (!result.ok) localConflict = true;
        finishPersistWrite(config.id, result.ok);
        notify('remove', result);
      });
    },
  };
  const store = create<S>()(persist(creator, {
    name,
    version: config.version,
    partialize: config.partialize,
    storage,
    merge: (persisted, current) => {
      if (!hydrationSucceeded || editedDuringHydration || localConflict) return current;
      const { value, issues } = config.validate(persisted, current as S);
      reportDataIssues(`store:${config.id}`, issues);
      return value;
    },
    onRehydrateStorage: () => {
      if (hydrating === 0) editedDuringHydration = pendingWrites > 0;
      else editedDuringHydration ||= pendingWrites > 0;
      hydrating += 1;
      if (editedDuringHydration) localConflict = true;
      hydrationSucceeded = false;
      config.onBeforeHydrate?.();
      return (state, error) => {
        hydrating -= 1;
        if (error) console.error(`Unable to hydrate ${config.id}.`, error);
        else if (state && hydrationSucceeded && !editedDuringHydration && !localConflict) config.onHydrated?.(state);
        config.onHydrateSettled?.();
      };
    },
  }));
  registerHydration(store as unknown as import('./hydration').HydratableStore);
  registerStoreScope(config.id, config.scope);
  return {
    store,
    coordinator: {
      resetSession: () => {
        hydrating = 0;
        editedDuringHydration = false;
        hydrationSucceeded = false;
        localConflict = false;
        pendingWrites = 0;
        coordinator.resetSession();
      },
      write: (value: Parameters<typeof coordinator.write>[0], guard?: () => boolean) => {
        if (hydrating || localConflict) {
          beginPersistWrite(config.id);
          finishPersistWrite(config.id, false);
          return Promise.resolve({ ok: false, reason: 'conflict' } as const);
        }
        pendingWrites += 1;
        beginPersistWrite(config.id);
        return coordinator.write(value, () => !hydrating && !localConflict && (guard?.() ?? true)).then((result) => {
          pendingWrites -= 1;
          finishPersistWrite(config.id, result.ok);
          return result;
        });
      },
      remove: (guard?: () => boolean) => {
        if (hydrating || localConflict) {
          beginPersistWrite(config.id);
          finishPersistWrite(config.id, false);
          return Promise.resolve({ ok: false, reason: 'conflict' } as const);
        }
        pendingWrites += 1;
        beginPersistWrite(config.id);
        return coordinator.remove(() => !hydrating && !localConflict && (guard?.() ?? true)).then((result) => {
          pendingWrites -= 1;
          finishPersistWrite(config.id, result.ok);
          return result;
        });
      },
    },
  };
}
