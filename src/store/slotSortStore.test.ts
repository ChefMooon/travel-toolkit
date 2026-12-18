import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetVersionedStorageSession } from './persist';
import { useSlotSortStore } from './slotSortStore';

const KEY = 'travel-toolkit-slot-sort';

beforeEach(() => localStorage.clear());

async function rehydrateWith(raw: string) {
  window.localStorage.setItem(KEY, raw);
  await useSlotSortStore.persist.rehydrate();
}

describe('slotSortStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSlotSortStore.setState(useSlotSortStore.getInitialState(), true);
    localStorage.clear();
    resetVersionedStorageSession();
  });

  it('defaults to manual', () => {
    expect(useSlotSortStore.getState().sort).toBe('manual');
  });

  it('writes the envelope to localStorage on setSort', () => {
    useSlotSortStore.getState().setSort('date');
    const envelope = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    expect(envelope).toEqual({ state: { sort: 'date' }, version: 0 });
  });

  it('restores a stored sort on rehydrate', async () => {
    await rehydrateWith(JSON.stringify({ state: { sort: 'name' }, version: 0 }));
    expect(useSlotSortStore.getState().sort).toBe('name');
  });

  it('falls back to manual for an unknown sort', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await rehydrateWith(JSON.stringify({ state: { sort: 'bogus' }, version: 0 }));
    expect(useSlotSortStore.getState().sort).toBe('manual');
  });

  it('falls back to manual for unparseable storage', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await rehydrateWith('not json{');
    expect(useSlotSortStore.getState().sort).toBe('manual');
  });
});
