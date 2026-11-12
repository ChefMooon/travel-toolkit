import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistedStoreConfig } from './types';
import { createPersistedStore } from './createPersistedStore';
import { areStoresHydrated, resetHydrationRegistry, whenStoresHydrated } from './hydration';
import { getStoreScopes } from './scopes';
import { resetVersionedStorageSession } from './versionedStorage';

type State = { count: number; label: string };
const defaults: State = { count: 0, label: 'default' };
function setup(overrides: Partial<PersistedStoreConfig<State, State>> = {}) {
  const config: PersistedStoreConfig<State, State> = {
    id: 'forecast', version: 0, scope: 'device-local', partialize: (state) => state,
    validate: (raw) => ({ value: raw as State, issues: [] }), ...overrides,
  };
  return createPersistedStore<State, State>(config, () => defaults);
}

describe('createPersistedStore', () => {
  beforeEach(() => { localStorage.clear(); resetVersionedStorageSession(); resetHydrationRegistry(); });

  it('returns the real zustand hook with persist helpers', () => {
    const store = setup();
    expect(store.getState()).toEqual(defaults);
    expect(typeof store.persist.rehydrate).toBe('function');
    expect(typeof store.persist.clearStorage).toBe('function');
  });

  it('merge reports validate issues with source store:forecast', async () => {
    localStorage.setItem('travel-toolkit-forecast-data', JSON.stringify({ state: { count: 8, label: 'saved' }, version: 0 }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = setup({ validate: () => ({ value: { count: 8, label: 'saved' }, issues: [{ code: 'field-invalid', path: 'x', action: 'defaulted' }] }) });
    await store.persist.rehydrate();
    expect(warn).toHaveBeenCalledWith('[data]', 'store:forecast', expect.objectContaining({ code: 'field-invalid' }));
  });

  it('onBeforeHydrate onHydrated and onHydrateSettled run in order on rehydrate', async () => {
    const order: string[] = [];
    localStorage.setItem('travel-toolkit-forecast-data', JSON.stringify({ state: defaults, version: 0 }));
    const store = setup({ onBeforeHydrate: () => order.push('before'), onHydrated: () => order.push('hydrated'), onHydrateSettled: () => order.push('settled') });
    order.length = 0;
    await store.persist.rehydrate();
    expect(order).toEqual(['before', 'hydrated', 'settled']);
  });

  it('onHydrateSettled runs after a hydration error', async () => {
    const settled = vi.fn();
    const store = setup({ onHydrateSettled: settled, validate: () => { throw new Error('bad validation'); } });
    localStorage.setItem('travel-toolkit-forecast-data', JSON.stringify({ state: defaults, version: 0 }));
    await store.persist.rehydrate();
    expect(settled).toHaveBeenCalled();
  });

  it('registers hydration and scope', () => {
    setup();
    expect(areStoresHydrated()).toBe(true);
    expect(getStoreScopes().forecast).toBe('device-local');
  });

  it('whenStoresHydrated resolves', async () => {
    setup();
    await expect(whenStoresHydrated()).resolves.toBeUndefined();
  });
});
