import { create } from 'zustand';
import type { Mutate, StoreApi, StateCreator, UseBoundStore } from 'zustand';
import { persist } from 'zustand/middleware';
import { reportDataIssues } from '@/lib/dataIssues';
import { registerHydration } from './hydration';
import { registerStoreScope } from './scopes';
import { storageKey } from './keys';
import { consumeSuppressedPersistWrite, createStorageCoordinator, createVersionedStorage } from './versionedStorage';
import type { CoordinatedResult, PersistedStoreConfig } from './types';
import type { PersistStorage } from 'zustand/middleware';

export function createPersistedStore<S, P extends object>(
  config: PersistedStoreConfig<S, P>,
  creator: StateCreator<S, [['zustand/persist', unknown]]>,
): UseBoundStore<Mutate<StoreApi<S>, [['zustand/persist', P]]>> {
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

/** Opt-in cutover API. Existing stores keep the synchronous adapter until all callers migrate. */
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
      hydrationSucceeded = result.ok && !conflicted;
      notify('hydrate', conflicted ? { ok: false, reason: 'conflict' } : result);
      return hydrationSucceeded && result.ok ? result.value : null;
    },
    setItem(_name, value) {
      if (consumeSuppressedPersistWrite(name, value)) return;
      if (hydrating) {
        editedDuringHydration = true;
        localConflict = true;
        notify('write', { ok: false, reason: 'conflict' });
        return;
      }
      if (localConflict) { notify('write', { ok: false, reason: 'conflict' }); return; }
      pendingWrites += 1;
      void coordinator.write(value, () => !localConflict && !hydrating).then((result) => {
        pendingWrites -= 1;
        if (!result.ok) localConflict = true;
        notify('write', result);
      });
    },
    removeItem() {
      if (hydrating) {
        editedDuringHydration = true;
        localConflict = true;
        notify('remove', { ok: false, reason: 'conflict' });
        return;
      }
      if (localConflict) { notify('remove', { ok: false, reason: 'conflict' }); return; }
      pendingWrites += 1;
      void coordinator.remove(() => !localConflict && !hydrating).then((result) => {
        pendingWrites -= 1;
        if (!result.ok) localConflict = true;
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
      write: (value: Parameters<typeof coordinator.write>[0], guard?: () => boolean) => {
        if (hydrating || localConflict) return Promise.resolve({ ok: false, reason: 'conflict' } as const);
        pendingWrites += 1;
        return coordinator.write(value, () => !hydrating && !localConflict && (guard?.() ?? true)).then((result) => {
          pendingWrites -= 1;
          if (!result.ok) localConflict = true;
          return result;
        });
      },
      remove: (guard?: () => boolean) => {
        if (hydrating || localConflict) return Promise.resolve({ ok: false, reason: 'conflict' } as const);
        pendingWrites += 1;
        return coordinator.remove(() => !hydrating && !localConflict && (guard?.() ?? true)).then((result) => {
          pendingWrites -= 1;
          if (!result.ok) localConflict = true;
          return result;
        });
      },
    },
  };
}
