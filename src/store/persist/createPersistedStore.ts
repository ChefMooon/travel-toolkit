import { create } from 'zustand';
import type { Mutate, StoreApi, StateCreator, UseBoundStore } from 'zustand';
import { persist } from 'zustand/middleware';
import { reportDataIssues } from '@/lib/dataIssues';
import { registerHydration } from './hydration';
import { registerStoreScope } from './scopes';
import { storageKey } from './keys';
import { createVersionedStorage } from './versionedStorage';
import type { PersistedStoreConfig } from './types';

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
