import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MAX_GROUP_DISCLOSURES, useDisclosure, useDisclosureStore, useGroupDisclosure } from './disclosureStore';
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
    expect(envelope.state).toEqual({ open: { route: true }, groups: [] });
    expect(envelope.version).toBe(2);
  });

  it('restores stored booleans on rehydrate', async () => {
    await rehydrateWith(JSON.stringify({ state: { open: { route: true, 'cost-breakdown': false } }, version: 2 }));
    expect(useDisclosureStore.getState().open).toEqual({ route: true, 'cost-breakdown': false });
  });

  it('disclosure: non-boolean entries are dropped', async () => {
    await rehydrateWith(JSON.stringify({
      state: { open: { route: true, bogus: true, 'extra-currencies': 'yes', 'cost-breakdown': 1 } },
      version: 2,
    }));
    expect(useDisclosureStore.getState().open).toEqual({ route: true });
  });

  it.each([
    ['non-object state', JSON.stringify({ state: 'junk', version: 2 })],
    ['non-object open', JSON.stringify({ state: { open: 5 }, version: 2 })],
    ['garbage payload', 'not json{'],
  ])('tolerates %s', async (_label, raw) => {
    await rehydrateWith(raw);
    expect(useDisclosureStore.getState().open).toEqual({});
    expect(useDisclosureStore.getState().groups).toEqual([]);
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

const backupKey = `travel-toolkit-backup-v1.6:${KEY}`;
const envelope = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
const groupIds = () => useDisclosureStore.getState().groups.map((g) => g.id);

describe('disclosureStore v2 groups', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
    localStorage.clear();
    resetVersionedStorageSession();
  });

  it('migrates v1 fixed preferences with an empty group list, keeping a one-time backup', async () => {
    const v1 = JSON.stringify({ state: { open: { route: true, 'cost-breakdown': false, bogus: true } }, version: 1 });
    await rehydrateWith(v1);
    expect(useDisclosureStore.getState().open).toEqual({ route: true, 'cost-breakdown': false });
    expect(useDisclosureStore.getState().groups).toEqual([]);
    expect(envelope()).toEqual({ state: { open: { route: true, 'cost-breakdown': false }, groups: [] }, version: 2 });
    expect(JSON.parse(localStorage.getItem(backupKey) ?? 'null').raw).toBe(v1);
  });

  it('does not rewrite the backup on a second hydrate', async () => {
    const v1 = JSON.stringify({ state: { open: { route: true } }, version: 1 });
    await rehydrateWith(v1);
    const first = localStorage.getItem(backupKey);
    await useDisclosureStore.persist.rehydrate();
    expect(localStorage.getItem(backupKey)).toBe(first);
    expect(useDisclosureStore.getState().open).toEqual({ route: true });
  });

  it('blocks writes and keeps v1 data when the migration backup cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const v1 = JSON.stringify({ state: { open: { route: true } }, version: 1 });
    window.localStorage.setItem(KEY, v1);
    const realSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === backupKey) throw new Error('quota');
      return realSet.call(this, key, value);
    });
    await useDisclosureStore.persist.rehydrate();
    expect(useDisclosureStore.getState().open).toEqual({ route: true });
    useDisclosureStore.getState().setGroupOpen('g1', false);
    expect(localStorage.getItem(KEY)).toBe(v1);
    expect(localStorage.getItem(backupKey)).toBeNull();
  });

  it('quarantines a newer envelope and does not overwrite it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const future = JSON.stringify({ state: { open: {}, groups: [] }, version: 3 });
    await rehydrateWith(future);
    expect(useDisclosureStore.getState().groups).toEqual([]);
    useDisclosureStore.getState().setGroupOpen('g1', false);
    expect(localStorage.getItem(KEY)).toBe(future);
  });

  it('writes version 2 envelopes so a v1 build quarantines them rather than reading groups', () => {
    useDisclosureStore.getState().setGroupOpen('g1', false);
    expect(envelope().version).toBe(2);
    expect(envelope().state.groups).toEqual([{ id: 'g1', open: false }]);
  });

  it('persists and restores group choices in order across reload', async () => {
    useDisclosureStore.getState().setGroupOpen('b', false);
    useDisclosureStore.getState().setGroupOpen('a', false);
    const raw = localStorage.getItem(KEY)!;
    useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
    await rehydrateWith(raw);
    expect(useDisclosureStore.getState().groups).toEqual([{ id: 'b', open: false }, { id: 'a', open: false }]);
  });

  it('drops invalid group entries, keeps fixed keys, and dedupes ids keeping the newest', async () => {
    await rehydrateWith(JSON.stringify({ state: {
      open: { route: true },
      groups: [{ id: 'a', open: false }, null, { id: '', open: true }, { id: 5, open: true }, { id: 'c', open: 'no' },
        { id: 'b', open: true }, { id: 'a', open: true }, 'x'],
    }, version: 2 }));
    expect(useDisclosureStore.getState().open).toEqual({ route: true });
    expect(useDisclosureStore.getState().groups).toEqual([{ id: 'b', open: true }, { id: 'a', open: true }]);
  });

  it('ignores a non-array groups value', async () => {
    await rehydrateWith(JSON.stringify({ state: { open: { route: false }, groups: { a: false } }, version: 2 }));
    expect(useDisclosureStore.getState().groups).toEqual([]);
    expect(useDisclosureStore.getState().open).toEqual({ route: false });
  });

  it('keeps numeric-like opaque ids in explicit order', () => {
    for (const id of ['10', '2', '1', 'b', 'a']) useDisclosureStore.getState().setGroupOpen(id, false);
    expect(groupIds()).toEqual(['10', '2', '1', 'b', 'a']);
  });

  it('keeps only the 200 newest of 201 distinct groups and evicts the oldest', () => {
    for (let i = 0; i < MAX_GROUP_DISCLOSURES + 1; i += 1) useDisclosureStore.getState().setGroupOpen(`g${i}`, false);
    expect(useDisclosureStore.getState().groups).toHaveLength(MAX_GROUP_DISCLOSURES);
    expect(groupIds()[0]).toBe('g1');
    expect(groupIds().at(-1)).toBe(`g${MAX_GROUP_DISCLOSURES}`);
    expect(envelope().state.groups).toHaveLength(MAX_GROUP_DISCLOSURES);
  });

  it('trims an over-limit stored list to the newest 200 on hydration', async () => {
    const groups = Array.from({ length: 205 }, (_, i) => ({ id: `g${i}`, open: false }));
    await rehydrateWith(JSON.stringify({ state: { open: {}, groups }, version: 2 }));
    expect(useDisclosureStore.getState().groups).toHaveLength(MAX_GROUP_DISCLOSURES);
    expect(groupIds()[0]).toBe('g5');
  });

  it('an actual change makes a group newest; the same value does not', () => {
    const { setGroupOpen } = useDisclosureStore.getState();
    setGroupOpen('a', false);
    setGroupOpen('b', false);
    setGroupOpen('a', false);
    expect(groupIds()).toEqual(['a', 'b']);
    setGroupOpen('a', true);
    expect(useDisclosureStore.getState().groups).toEqual([{ id: 'b', open: false }, { id: 'a', open: true }]);
  });

  it('setting an unstored group to its default open value stores nothing', () => {
    useDisclosureStore.getState().setGroupOpen('a', true);
    expect(useDisclosureStore.getState().groups).toEqual([]);
    expect(envelope()?.state.groups ?? []).toEqual([]);
  });

  it('ignores an empty group id, which hydration would drop', () => {
    useDisclosureStore.getState().setGroupOpen('', false);
    expect(useDisclosureStore.getState().groups).toEqual([]);
  });

  it('a mounted group returns to open when its entry is evicted', () => {
    const { result } = renderHook(() => useGroupDisclosure('g0'));
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    act(() => {
      for (let i = 1; i <= MAX_GROUP_DISCLOSURES; i += 1) useDisclosureStore.getState().setGroupOpen(`g${i}`, false);
    });
    expect(result.current[0]).toBe(true);
  });
});

describe('useGroupDisclosure', () => {
  afterEach(() => {
    useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
    localStorage.clear();
  });

  it('defaults open and tracks each group independently', () => {
    const a = renderHook(() => useGroupDisclosure('a'));
    const b = renderHook(() => useGroupDisclosure('b'));
    expect(a.result.current[0]).toBe(true);
    act(() => a.result.current[1](false));
    expect(a.result.current[0]).toBe(false);
    expect(b.result.current[0]).toBe(true);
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
