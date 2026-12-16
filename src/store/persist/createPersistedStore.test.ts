import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoordinatedResult, PersistedStoreConfig } from './types';
import { createCoordinatedPersistedStore, createPersistedStore } from './createPersistedStore';
import { areStoresHydrated, resetHydrationRegistry, whenStoresHydrated } from './hydration';
import { getStoreScopes } from './scopes';
import { resetVersionedStorageSession, withoutPersistWrite } from './versionedStorage';
import { useToastStore } from '@/store/toastStore';
import { isPersistDurabilityUnsafe } from './durability';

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
  beforeEach(() => {
    localStorage.clear(); resetVersionedStorageSession(); resetHydrationRegistry();
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } });
  });
  afterEach(() => vi.unstubAllGlobals());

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

  it('registers hydration and scope', async () => {
    setup();
    await whenStoresHydrated();
    expect(areStoresHydrated()).toBe(true);
    expect(getStoreScopes().forecast).toBe('device-local');
  });

  it('whenStoresHydrated resolves', async () => {
    setup();
    await expect(whenStoresHydrated()).resolves.toBeUndefined();
  });
});

describe('isolated coordinated Zustand storage', () => {
  beforeEach(() => { localStorage.clear(); resetVersionedStorageSession(); resetHydrationRegistry(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  function setupCoordinated(onResult: (operation: 'hydrate' | 'write' | 'remove', result: CoordinatedResult<unknown>) => void = vi.fn()) {
    const config: PersistedStoreConfig<State, State> = {
      id: 'forecast', version: 0, scope: 'device-local', partialize: (state) => state,
      validate: (raw, current) => ({ value: raw ? raw as State : current, issues: [] }),
    };
    return createCoordinatedPersistedStore(config, () => defaults, onResult);
  }

  it('completes hydration after the lock and preserves a direct edit made while waiting', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => { await gate; return run(); } } });
    const raw = JSON.stringify({ state: { count: 8, label: 'saved' }, version: 0 });
    localStorage.setItem('travel-toolkit-forecast-data', raw);
    const results = vi.fn();
    const { store } = setupCoordinated(results);
    expect(areStoresHydrated()).toBe(false);
    store.setState({ count: 7, label: 'edited' });
    release();
    await whenStoresHydrated();
    expect(store.getState()).toEqual({ count: 7, label: 'edited' });
    expect(localStorage.getItem('travel-toolkit-forecast-data')).toBe(raw);
    expect(results).toHaveBeenCalledWith('hydrate', { ok: false, reason: 'conflict' });
    store.setState({ count: 9 });
    expect(localStorage.getItem('travel-toolkit-forecast-data')).toBe(raw);
    vi.unstubAllGlobals();
  });

  it('finishes hydration and reports rejected lock or read errors without writing', async () => {
    for (const failure of ['lock', 'read']) {
      resetHydrationRegistry();
      resetVersionedStorageSession();
      const request = failure === 'lock' ? vi.fn().mockRejectedValue(new Error('no lock')) : vi.fn(async (_name, _opts, run) => run());
      vi.stubGlobal('navigator', { locks: { request } });
      const read = failure === 'read' ? vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no read'); }) : null;
      const results = vi.fn();
      const { store } = setupCoordinated(results);
      await whenStoresHydrated();
      expect(store.persist.hasHydrated()).toBe(true);
      expect(results).toHaveBeenCalledWith('hydrate', { ok: false, reason: failure === 'lock' ? 'unavailable' : 'io' });
      read?.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('recovers valid data through explicit rehydration after an initial read failure', async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } });
    localStorage.setItem('travel-toolkit-forecast-data', JSON.stringify({ state: { count: 8, label: 'saved' }, version: 0 }));
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no read'); });
    const { store, coordinator } = setupCoordinated();
    await whenStoresHydrated();
    expect(store.getState()).toEqual(defaults);
    read.mockRestore();
    await store.persist.rehydrate();
    expect(store.getState()).toEqual({ count: 8, label: 'saved' });
    expect(await coordinator.write({ state: { count: 9, label: 'saved' }, version: 0 })).toEqual({ ok: true, value: 'written' });
    expect(JSON.parse(localStorage.getItem('travel-toolkit-forecast-data')!).state).toEqual({ count: 9, label: 'saved' });
    vi.unstubAllGlobals();
  });

  it('allows an explicit write retry after an initial read and coordinated write both fail', async () => {
    const results = vi.fn();
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('read unavailable'); });
    let requestCount = 0;
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => {
      requestCount += 1;
      if (requestCount === 2) throw new Error('transient lock failure');
      return run();
    } } });
    const { store, coordinator } = setupCoordinated(results);
    await whenStoresHydrated();
    read.mockRestore();

    expect(await coordinator.write({ state: { count: 1, label: 'first' }, version: 0 })).toEqual({ ok: false, reason: 'unavailable' });
    await store.persist.rehydrate();
    expect(await coordinator.write({ state: { count: 2, label: 'retry' }, version: 0 })).toEqual({ ok: true, value: 'written' });
    expect(JSON.parse(localStorage.getItem('travel-toolkit-forecast-data')!).state).toEqual({ count: 2, label: 'retry' });
  });

  it('never writes when the read still fails during a protected attempt', async () => {
    const request = vi.fn(async (_name: string, _opts: unknown, run: () => unknown) => run());
    vi.stubGlobal('navigator', { locks: { request } });
    const raw = JSON.stringify({ state: { count: 8, label: 'saved' }, version: 0 });
    localStorage.setItem('travel-toolkit-forecast-data', raw);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no read'); });
    const { coordinator } = setupCoordinated();
    await whenStoresHydrated();
    expect(await coordinator.write({ state: { count: 7, label: 'edited' }, version: 0 })).toEqual({ ok: false, reason: 'io' });
    expect(request).toHaveBeenCalledTimes(2);
    expect(set).not.toHaveBeenCalled();
    read.mockRestore();
    expect(localStorage.getItem('travel-toolkit-forecast-data')).toBe(raw);
  });

  it('keeps edited data when a failed initial read later recovers during a write', async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } });
    const raw = JSON.stringify({ state: { count: 8, label: 'saved' }, version: 0 });
    localStorage.setItem('travel-toolkit-forecast-data', raw);
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no read'); });
    let resolveWrite!: () => void;
    const writeSettled = new Promise<void>((resolve) => { resolveWrite = resolve; });
    const results = vi.fn((operation: string) => { if (operation === 'write') resolveWrite(); });
    const { store } = setupCoordinated(results);
    await whenStoresHydrated();
    read.mockRestore();
    store.setState({ count: 7, label: 'edited' });
    await writeSettled;
    expect(results).toHaveBeenCalledWith('write', { ok: false, reason: 'conflict' });
    await store.persist.rehydrate();
    expect(results).toHaveBeenLastCalledWith('hydrate', { ok: false, reason: 'conflict' });
    expect(store.getState()).toEqual({ count: 7, label: 'edited' });
    store.setState({ count: 10 });
    expect(results).toHaveBeenLastCalledWith('write', { ok: false, reason: 'conflict' });
    expect(localStorage.getItem('travel-toolkit-forecast-data')).toBe(raw);
  });

  it.each(['write', 'remove'] as const)('does not duplicate an explicit %s failure toast on the local-conflict fast path', async (operation) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => { await gate; return run(); } } });
    useToastStore.getState().clearToasts();
    const results = vi.fn((kind: 'hydrate' | 'write' | 'remove', result: CoordinatedResult<unknown>) => {
      if ((kind === 'write' || kind === 'remove') && !result.ok) {
        useToastStore.getState().pushToast({ type: 'error', title: 'Storage failure', message: 'Adapter notification' });
      }
    });
    const { store, coordinator } = setupCoordinated(results);
    store.setState({ count: 7, label: 'edited during hydration' });
    expect(results).toHaveBeenCalledWith('write', { ok: false, reason: 'conflict' });
    release();
    await whenStoresHydrated();
    useToastStore.getState().clearToasts();
    results.mockClear();

    const result = operation === 'write'
      ? await coordinator.write({ state: { count: 8, label: 'explicit' }, version: 0 })
      : await coordinator.remove();
    expect(result).toEqual({ ok: false, reason: 'conflict' });
    useToastStore.getState().pushToast({ type: 'error', title: 'Could not save trip', message: 'Explicit retry guidance', action: { label: 'Retry', onAction: vi.fn() } });

    expect(results).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0]).toMatchObject({ title: 'Could not save trip', action: { label: 'Retry' } });
    expect(isPersistDurabilityUnsafe(['forecast'])).toBe(true);
  });

  it.each(['write', 'remove'] as const)('reports conflict when rehydration overlaps a pending coordinator %s', async (operation) => {
    let release!: () => void;
    let started!: () => void;
    let held = false;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { started = resolve; });
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => { const result = run(); if (held) { started(); await gate; } return result; } } });
    const results = vi.fn();
    const { store, coordinator } = setupCoordinated(results);
    await whenStoresHydrated();
    held = true;
    const pending = operation === 'write' ? coordinator.write({ state: { count: 3, label: 'x' }, version: 0 }) : coordinator.remove();
    await entered;
    const hydration = store.persist.rehydrate();
    release();
    await pending;
    await hydration;
    expect(results).toHaveBeenLastCalledWith('hydrate', { ok: false, reason: 'conflict' });
  });

  it('does not queue a duplicate write when publishing a confirmed envelope', async () => {
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } });
    const results = vi.fn();
    const { store, coordinator } = setupCoordinated(results);
    await whenStoresHydrated();
    const next = { state: { count: 3, label: 'saved' }, version: 0 };
    expect((await coordinator.write(next)).ok).toBe(true);
    results.mockClear();
    withoutPersistWrite('travel-toolkit-forecast-data', next, () => store.setState(next.state));
    await Promise.resolve();
    expect(results).not.toHaveBeenCalled();
    expect(store.getState()).toEqual(next.state);
  });

  it('does not let a queued direct write hide an earlier lock failure', async () => {
    let calls = 0;
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => {
      calls += 1;
      if (calls === 2) throw new Error('lock rejected');
      return run();
    } } });
    let resolveWrites!: () => void;
    const settled = new Promise<void>((resolve) => { resolveWrites = resolve; });
    const failures: string[] = [];
    const { store } = setupCoordinated((operation, result) => {
      if (operation === 'write' && !result.ok) {
        failures.push(result.reason);
        if (failures.length === 2) resolveWrites();
      }
    });
    await whenStoresHydrated();
    store.setState({ count: 1 });
    store.setState({ count: 2 });
    await settled;
    expect(failures).toEqual(['unavailable', 'conflict']);
    expect(store.getState().count).toBe(2);
    expect(localStorage.getItem('travel-toolkit-forecast-data')).toBeNull();
  });
});
