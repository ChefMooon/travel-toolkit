import { afterEach, describe, expect, it, vi } from 'vitest';
import { areStoresHydrated, registerHydration, resetHydrationRegistry, whenStoresHydrated, type HydratableStore } from './hydration';

function mockStore(hydrated: boolean) {
  const listeners: (() => void)[] = [];
  const store: HydratableStore = {
    persist: {
      hasHydrated: () => hydrated,
      onFinishHydration: (listener) => {
        listeners.push(listener as () => void);
        return () => undefined;
      },
    },
  };
  return { store, finish: () => { hydrated = true; for (const listener of listeners.splice(0)) listener(); } };
}

describe('hydration registry', () => {
  afterEach(() => resetHydrationRegistry());

  it('resolves immediately when all stores are hydrated', async () => {
    registerHydration(mockStore(true).store);
    expect(areStoresHydrated()).toBe(true);
    await expect(whenStoresHydrated()).resolves.toBeUndefined();
  });

  it('waits for onFinishHydration of pending stores', async () => {
    const pending = mockStore(false);
    registerHydration(mockStore(true).store);
    registerHydration(pending.store);
    expect(areStoresHydrated()).toBe(false);
    const resolved = vi.fn();
    const waiting = whenStoresHydrated().then(resolved);
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();
    pending.finish();
    await waiting;
    expect(resolved).toHaveBeenCalledOnce();
  });
});
