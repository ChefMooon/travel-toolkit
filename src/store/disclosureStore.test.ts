import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDisclosure, useDisclosureStore } from './disclosureStore';
import { resetVersionedStorageSession } from './persist';

const KEY = 'travel-toolkit-ui-state';

beforeEach(() => localStorage.clear());

async function rehydrateWith(raw: string) {
  window.localStorage.setItem(KEY, raw);
  await useDisclosureStore.persist.rehydrate();
}

describe('disclosureStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
    localStorage.clear();
    resetVersionedStorageSession();
  });

  it('defaults open to an empty object', () => {
    expect(useDisclosureStore.getState().open).toEqual({});
  });

  it('writes the envelope to localStorage on setOpen', () => {
    useDisclosureStore.getState().setOpen('route', true);
    const envelope = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    expect(envelope.state).toEqual({ open: { route: true } });
    expect(envelope.version).toBe(1);
  });

  it('restores stored booleans on rehydrate', async () => {
    await rehydrateWith(JSON.stringify({ state: { open: { route: true, 'cost-breakdown': false } }, version: 1 }));
    expect(useDisclosureStore.getState().open).toEqual({ route: true, 'cost-breakdown': false });
  });

  it('disclosure: non-boolean entries are dropped', async () => {
    await rehydrateWith(JSON.stringify({
      state: { open: { route: true, bogus: true, 'extra-currencies': 'yes', 'cost-breakdown': 1 } },
      version: 1,
    }));
    expect(useDisclosureStore.getState().open).toEqual({ route: true });
  });

  it.each([
    ['non-object state', JSON.stringify({ state: 'junk', version: 1 })],
    ['non-object open', JSON.stringify({ state: { open: 5 }, version: 1 })],
    ['garbage payload', 'not json{'],
  ])('tolerates %s', async (_label, raw) => {
    await rehydrateWith(raw);
    expect(useDisclosureStore.getState().open).toEqual({});
  });

  it('swallows storage write errors', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => useDisclosureStore.getState().setOpen('route', true)).not.toThrow();
    expect(useDisclosureStore.getState().open.route).toBe(true);
  });
});

describe('useDisclosure', () => {
  it('returns the fallback when unstored', () => {
    const { result } = renderHook(() => useDisclosure('route', true));
    expect(result.current[0]).toBe(true);
  });

  it('returns and updates the stored value after the setter', () => {
    const { result } = renderHook(() => useDisclosure('route', true));
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(useDisclosureStore.getState().open.route).toBe(false);
  });

  it('does not change when defaultOpen changes after mount', () => {
    const { result, rerender } = renderHook(({ d }) => useDisclosure('route', d), {
      initialProps: { d: false },
    });
    expect(result.current[0]).toBe(false);
    rerender({ d: true });
    expect(result.current[0]).toBe(false);
  });
});
