import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findRelatedOlderSlotIndex,
  findSlotIndexByTripId,
  findSlotIndexByTrip,
  findSlotIndexByUuid,
  getTripSaveStatus,
  normalizePersistedSaveSlotState,
  registerWorkingTripBridge,
  saveToSlotCoordinated,
  useSaveSlotStore,
} from './saveSlotStore';
import { useToastStore } from './toastStore';
import { MAX_TRIP_NAME_LENGTH, SAVE_SLOT_SCHEMA_VERSION, type SaveSlot, type TripMeta, type TripSnapshot } from './types';
import { clearDataIssueLog, getDataIssueLog } from '@/lib/dataIssues';
import { V160_SLOTS, V160_TRIP, FIXTURE_KEYS, V160_VERSIONS } from './persistedFixtures';
import { readPersisted, seedPersisted } from './persistTestHelpers';
import { useTripStore, type TripSaveIntent } from './tripStore';
import { resetVersionedStorageSession } from './persist';
import { computeSlotDetails } from '@/components/SaveDataPanel/slotDetails';

const baseSnapshot: TripSnapshot = {
  tripId: '111111',
  tripName: 'Trip One',
  globalMarkup: 66,
  couples: [],
  nonPayingTravellers: [],
  costs: [],
  exchangeRates: [],
  region: 'Europe',
  targetCurrency: 'USD',
};

const intentFor = (snapshot: TripSnapshot): TripSaveIntent => ({ snapshot, serialized: JSON.stringify(snapshot), identityRevision: 0, dateDraftError: '' });

describe('saveSlotStore', () => {
  beforeEach(() => {
    resetVersionedStorageSession();
    localStorage.clear();
    useSaveSlotStore.setState({ slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
    localStorage.clear();
    useToastStore.getState().clearToasts();
  });

  afterEach(() => {
    registerWorkingTripBridge(null);
    resetVersionedStorageSession();
    localStorage.clear();
  });

  it('does not publish a captured save when its intent changes while waiting', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let intentCurrent = true;
    let writes = 0;
    const save = saveToSlotCoordinated(0, intentFor(baseSnapshot), () => intentCurrent, async (_envelope, guard) => {
      await gate;
      if (!guard()) return { ok: false, reason: 'conflict' };
      writes += 1;
      return { ok: true, value: 'written' };
    });
    intentCurrent = false;
    release();
    expect(await save).toEqual({ ok: false, reason: 'conflict' });
    expect(writes).toBe(0);
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('does not publish a save when slots change during the write', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const save = saveToSlotCoordinated(0, intentFor(baseSnapshot), () => true, async (_envelope, guard) => {
      await gate;
      return guard() ? { ok: true, value: 'written' } : { ok: false, reason: 'conflict' };
    });
    useSaveSlotStore.getState().renameSlot(1, 'Newer');
    release();
    expect(await save).toEqual({ ok: false, reason: 'conflict' });
    expect(useSaveSlotStore.getState().labels[1]).toBe('Newer');
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('publishes the snapshot captured before waiting even if the input object changes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const snapshot = { ...baseSnapshot };
    const save = saveToSlotCoordinated(0, intentFor(snapshot), () => true, async (_envelope, guard) => {
      await gate;
      return guard() ? { ok: true, value: 'written' } : { ok: false, reason: 'conflict' };
    });
    snapshot.tripName = 'Mutated input';
    release();
    expect((await save).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Trip One');
  });

  it('rejects an outer save when a subscriber replaces its target during publication', () => {
    let nested = false;
    const unsubscribe = useSaveSlotStore.subscribe((state) => {
      if (!nested && state.slots[0]) {
        nested = true;
        expect(state.saveToSlot(0, { ...baseSnapshot, tripName: 'Replacement' }).ok).toBe(true);
      }
    });
    try {
      expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot)).toEqual({ ok: false, reason: 'io' });
      expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Replacement');
    } finally { unsubscribe(); }
  });

  it('v160 slots migrate once: backup, v2 ids, provenance metadata, and derived fields omitted from storage', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, V160_SLOTS, V160_VERSIONS.saveSlots);
    const original = localStorage.getItem(FIXTURE_KEYS.saveSlots);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await useSaveSlotStore.persist.rehydrate();
    const slot = useSaveSlotStore.getState().slots[0]!;
    const stored = readPersisted(FIXTURE_KEYS.saveSlots)!;
    const storedSlots = stored.state.slots as Array<Record<string, unknown> | null>;
    expect(JSON.parse(localStorage.getItem(`travel-toolkit-backup-v1.6:${FIXTURE_KEYS.saveSlots}`) ?? '{}')).toMatchObject({ backedUpAt: expect.any(String), raw: original });
    expect(slot).toMatchObject({ id: expect.any(String), origin: 'local', sortOrder: 0, schemaVersion: 2 });
    expect(slot.data.meta?.updatedAt).toBe(slot.savedAt);
    expect(slot).toHaveProperty('tripId', slot.data.tripId);
    expect(storedSlots[0]).not.toHaveProperty('tripId');
    expect(storedSlots[0]).not.toHaveProperty('tripName');
    expect(storedSlots[0]).not.toHaveProperty('coupleCount');
    expect(storedSlots[0]).not.toHaveProperty('costCount');
    expect(storedSlots[0]).not.toHaveProperty('targetCurrency');
    expect(setItem).toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('a second rehydrate writes nothing and slot ids stay stable', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, V160_SLOTS, V160_VERSIONS.saveSlots);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await useSaveSlotStore.persist.rehydrate();
    const ids = useSaveSlotStore.getState().slots.map((slot) => slot?.id ?? null);
    setItem.mockClear();
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().slots.map((slot) => slot?.id ?? null)).toEqual(ids);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('working trip and slot 0 share a uuid in both hydration orders', async () => {
    for (const order of ['slots-first', 'trip-first'] as const) {
      resetVersionedStorageSession();
      localStorage.clear();
      seedPersisted(FIXTURE_KEYS.trip, V160_TRIP, V160_VERSIONS.trip);
      seedPersisted(FIXTURE_KEYS.saveSlots, V160_SLOTS, V160_VERSIONS.saveSlots);
      if (order === 'slots-first') {
        await useSaveSlotStore.persist.rehydrate();
        await useTripStore.persist.rehydrate();
      } else {
        await useTripStore.persist.rehydrate();
        await useSaveSlotStore.persist.rehydrate();
      }
      expect(useTripStore.getState().getSnapshot().meta?.uuid).toBe(useSaveSlotStore.getState().slots[0]?.data.meta?.uuid);
    }
  });

  it('snapshotsEqual is true across a refresh that changes only provenance', () => {
    const saved = { ...baseSnapshot, exchangeRates: [{ currency: 'EUR', rateToUSD: 1.2, isOverridden: false, fetchedAt: '2026-11-10T00:00:00.000Z', asOf: '2026-11-09', source: 'frankfurter' as const }] };
    const refreshed = { ...saved, exchangeRates: [{ ...saved.exchangeRates[0]!, fetchedAt: '2026-11-11T00:00:00.000Z', asOf: '2026-11-10' }] };
    useSaveSlotStore.getState().saveToSlot(0, saved);
    expect(findRelatedOlderSlotIndex(useSaveSlotStore.getState().slots, refreshed)).toBe(-1);
  });

  it('preserves empty and occupied slots on storage failure and retries successfully', () => {
    const initial = useSaveSlotStore.getState().slots;
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot)).toEqual({ ok: false, reason: 'io' });
    expect(useSaveSlotStore.getState().slots).toBe(initial);
    write.mockRestore();
    expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot).ok).toBe(true);
    const occupied = useSaveSlotStore.getState().slots;
    const raw = localStorage.getItem('travel-toolkit-save-slots');
    const denied = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    expect(useSaveSlotStore.getState().saveToSlot(0, { ...baseSnapshot, tripName: 'Changed' })).toEqual({ ok: false, reason: 'io' });
    expect(useSaveSlotStore.getState().slots).toBe(occupied);
    expect(localStorage.getItem('travel-toolkit-save-slots')).toBe(raw);
    denied.mockRestore();
    expect(useSaveSlotStore.getState().saveToSlot(0, { ...baseSnapshot, tripName: 'Changed' }).ok).toBe(true);
  });

  it('persists a different slot update made by a save subscriber', () => {
    let changed = false;
    const unsubscribe = useSaveSlotStore.subscribe(() => {
      if (changed) return;
      changed = true;
      useSaveSlotStore.getState().renameSlot(1, 'Listener label');
    });
    try {
      expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot).ok).toBe(true);
      expect(JSON.parse(localStorage.getItem('travel-toolkit-save-slots')!).state.labels[1]).toBe('Listener label');
    } finally { unsubscribe(); }
  });

  it('persists a subscriber change followed by a same-tick revert during save', () => {
    let subscriberStep = 0;
    const unsubscribe = useSaveSlotStore.subscribe(() => {
      if (subscriberStep === 0) {
        subscriberStep = 1;
        useSaveSlotStore.getState().renameSlot(1, 'Temporary label');
      } else if (subscriberStep === 1) {
        subscriberStep = 2;
        useSaveSlotStore.getState().renameSlot(1, 'Slot 2');
      }
    });
    try {
      expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot).ok).toBe(true);
      const stored = JSON.parse(localStorage.getItem('travel-toolkit-save-slots')!);
      expect(subscriberStep).toBe(2);
      expect(stored.state.labels).toEqual(useSaveSlotStore.getState().labels);
      expect(stored.state.labels[1]).toBe('Slot 2');
      expect(stored.state.slots[0].data.tripId).toBe('111111');
    } finally { unsubscribe(); }
  });

  it('writes the save slots key exactly once for a confirmed save', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot).ok).toBe(true);
    expect(set.mock.calls.filter(([name]) => name === 'travel-toolkit-save-slots')).toHaveLength(1);
  });

  it('keeps slots, labels, and working metadata unchanged when the key is blocked', async () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const raw = JSON.stringify({ state: { slots: [], labels: [] }, version: 99 });
    const saved = useSaveSlotStore.getState().slots[0]!;
    localStorage.setItem('travel-toolkit-save-slots', raw);
    await useSaveSlotStore.persist.rehydrate();
    useSaveSlotStore.setState({ slots: [saved, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
    const blockedState = useSaveSlotStore.getState();
    const blockedRaw = localStorage.getItem('travel-toolkit-save-slots');
    const meta = saved.data.meta!;
    const adopted: TripMeta[] = [];
    registerWorkingTripBridge({ getUuid: () => meta.uuid, adoptMeta: (next) => adopted.push(next) });
    const slotSnapshot = { ...baseSnapshot, tripId: '222222', meta };
    expect(useSaveSlotStore.getState().verifySavedSlot(0)).toEqual({ ok: false, reason: 'blocked' });
    expect(useSaveSlotStore.getState().saveToSlot(1, slotSnapshot)).toEqual({ ok: false, reason: 'blocked' });
    expect(useSaveSlotStore.getState().saveCopyToSlot(1, slotSnapshot, [])).toEqual({ ok: false, reason: 'blocked' });
    expect(useSaveSlotStore.getState().slots).toBe(blockedState.slots);
    expect(useSaveSlotStore.getState().labels).toBe(blockedState.labels);
    expect(adopted).toEqual([]);
    expect(localStorage.getItem('travel-toolkit-save-slots')).toBe(blockedRaw);
  });

  it('verifies equal without a write after hydrating a saved slot', async () => {
    expect(useSaveSlotStore.getState().saveToSlot(0, baseSnapshot).ok).toBe(true);
    await useSaveSlotStore.persist.rehydrate();
    const set = vi.spyOn(Storage.prototype, 'setItem');
    set.mockClear();
    expect(useSaveSlotStore.getState().verifySavedSlot(0)).toEqual({ ok: true, result: 'equal' });
    expect(set.mock.calls.filter(([name]) => name === 'travel-toolkit-save-slots')).toHaveLength(0);
  });

  it('saves successfully after hydrating both legacy and current v1 envelopes', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, V160_SLOTS, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().saveToSlot(2, { ...baseSnapshot, tripId: '333333' }).ok).toBe(true);

    resetVersionedStorageSession();
    const current = localStorage.getItem(FIXTURE_KEYS.saveSlots)!;
    localStorage.setItem(FIXTURE_KEYS.saveSlots, current);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().saveToSlot(2, { ...baseSnapshot, tripId: '444444' }).ok).toBe(true);
  });

  it('saves to an empty slot and records metadata', () => {
    const ok = useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const slot = useSaveSlotStore.getState().slots[0];

    expect(ok.ok).toBe(true);
    expect(slot).not.toBeNull();
    expect(slot?.tripId).toBe('111111');
    expect(slot?.schemaVersion).toBe(SAVE_SLOT_SCHEMA_VERSION);
    expect(slot?.label).toBe('Slot 1');
    expect(slot?.data.meta).toMatchObject({ uuid: expect.any(String), createdAt: expect.any(String), updatedAt: null, revision: 0 });
    expect(slot?.origin).toBe('local');
    expect(slot?.sortOrder).toBe(0);
  });

  it('loads a saved snapshot', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const loaded = useSaveSlotStore.getState().loadFromSlot(0);
    expect(loaded).toMatchObject({ ...baseSnapshot, tripStartDate: '', tripEndDate: '', stops: [], meta: { uuid: expect.any(String), schemaVersion: 2 } });
  });

  it('strips legacy theme from loaded and persisted save slots', () => {
    const legacySnapshot = { ...baseSnapshot, theme: 'dark' } as TripSnapshot;
    const normalized = normalizePersistedSaveSlotState({
      slots: [{
        tripId: legacySnapshot.tripId,
        tripName: legacySnapshot.tripName,
        data: legacySnapshot,
      } as never],
    });

    expect(normalized.slots[0]?.data).not.toHaveProperty('theme');
    expect(useSaveSlotStore.getState().saveToSlot(0, legacySnapshot).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]?.data).not.toHaveProperty('theme');
    expect(useSaveSlotStore.getState().loadFromSlot(0)).not.toHaveProperty('theme');
  });

  it('rewrites legacy slot themes out of localStorage during hydration', () => {
    const legacySnapshot = { ...baseSnapshot, theme: 'dark' };
    const persistedSlot = {
      id: 'slot-0', origin: 'local', sortOrder: 0,
      slotIndex: 0,
      schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
      label: 'Legacy label',
      tripId: legacySnapshot.tripId,
      tripName: legacySnapshot.tripName,
      savedAt: new Date().toISOString(),
      coupleCount: 0,
      costCount: 0,
      targetCurrency: legacySnapshot.targetCurrency,
      data: legacySnapshot,
    };
    localStorage.setItem('travel-toolkit-save-slots', JSON.stringify({
      state: { slots: [persistedSlot, null, null], labels: ['Legacy label', 'Slot 2', 'Slot 3'] },
      version: 1,
    }));

    useSaveSlotStore.persist.rehydrate();

    const stored = JSON.parse(localStorage.getItem('travel-toolkit-save-slots') ?? '{}');
    expect(stored.state.slots[0].label).toBe('Legacy label');
    expect(stored.state.slots[0].data).not.toHaveProperty('theme');
  });

  it('ignores legacy theme-only differences when comparing saved trips', () => {
    const legacySlot = {
      id: 'slot-0', origin: 'local', sortOrder: 0,
      slotIndex: 0,
      schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
      label: 'Slot 1',
      tripId: baseSnapshot.tripId,
      tripName: baseSnapshot.tripName,
      savedAt: new Date().toISOString(),
      coupleCount: 0,
      costCount: 0,
      targetCurrency: baseSnapshot.targetCurrency,
      data: { ...baseSnapshot, theme: 'dark' },
    } as SaveSlot;

    expect(findRelatedOlderSlotIndex([legacySlot, null, null], baseSnapshot)).toBe(-1);
  });

  it('treats snapshots that differ only in meta as equal', () => {
    const saved = { ...baseSnapshot, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    const live = { ...saved, meta: { ...saved.meta, revision: 5 } };
    expect(findRelatedOlderSlotIndex([{
      id: 'slot-0', origin: 'local', sortOrder: 0,
      slotIndex: 0, schemaVersion: SAVE_SLOT_SCHEMA_VERSION, label: 'Slot 1', tripId: saved.tripId,
      tripName: saved.tripName, savedAt: '2026-11-01T10:00:00.000Z', coupleCount: 0, costCount: 0,
      targetCurrency: saved.targetCurrency, data: saved,
    }, null, null], live)).toBe(-1);
  });

  it('rejects duplicate trip IDs across different slots', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const ok = useSaveSlotStore.getState().saveToSlot(1, {
      ...baseSnapshot,
      tripName: 'Trip Duplicate',
    });

    expect(ok.ok).toBe(false);
    expect(useSaveSlotStore.getState().slots[1]).toBeNull();
    const toasts = useToastStore.getState().toasts;
    expect(toasts[toasts.length - 1]?.title).toBe('Duplicate trip ID');
  });

  it('save to another slot while the home slot holds the same uuid and the label differs stores a fork with forkedFrom', () => {
    const meta = { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null };
    const adopted: TripMeta[] = [];
    registerWorkingTripBridge({ getUuid: () => meta.uuid, adoptMeta: (next) => adopted.push(next) });
    const original = { ...baseSnapshot, meta };
    expect(useSaveSlotStore.getState().saveToSlot(0, original).ok).toBe(true);
    expect(useSaveSlotStore.getState().saveToSlot(1, { ...original, tripId: '222222' }).ok).toBe(true);
    const fork = useSaveSlotStore.getState().slots[1]!.data.meta!;
    expect(fork.uuid).not.toBe(meta.uuid);
    expect(fork.forkedFrom).toBe(meta.uuid);
    expect(adopted).toEqual([fork]);
    expect(findSlotIndexByUuid(useSaveSlotStore.getState().slots, meta.uuid)).toBe(0);
    expect(findSlotIndexByUuid(useSaveSlotStore.getState().slots, undefined)).toBe(-1);
  });

  it('saving a loaded slot trip back to the same slot keeps the uuid', () => {
    const saved = { ...baseSnapshot, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    useSaveSlotStore.getState().saveToSlot(0, saved);
    const uuid = useSaveSlotStore.getState().slots[0]!.data.meta!.uuid;
    expect(useSaveSlotStore.getState().saveToSlot(0, useSaveSlotStore.getState().loadFromSlot(0)!).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]!.data.meta!.uuid).toBe(uuid);
  });

  it('save copy forks with a new uuid and forkedFrom', () => {
    const source = { ...baseSnapshot, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    const result = useSaveSlotStore.getState().saveCopyToSlot(0, source, []);
    expect(result.ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]!.data.meta).toMatchObject({ forkedFrom: source.meta.uuid, revision: 0, updatedAt: null });
    expect(useSaveSlotStore.getState().slots[0]!.data.meta!.uuid).not.toBe(source.meta.uuid);
  });

  it('saving to an empty slot an unsaved trip keeps its uuid', () => {
    const source = { ...baseSnapshot, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    expect(useSaveSlotStore.getState().saveToSlot(0, source).ok).toBe(true);
    expect(useSaveSlotStore.getState().slots[0]!.data.meta).toEqual(source.meta);
  });

  it('finds related older slot only when trip ID matches and snapshot differs', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const slots = useSaveSlotStore.getState().slots;

    const identicalIndex = findRelatedOlderSlotIndex(slots, baseSnapshot);
    expect(identicalIndex).toBe(-1);

    const changedSnapshot = {
      ...baseSnapshot,
      tripName: 'Trip One Revised',
    };
    const relatedIndex = findRelatedOlderSlotIndex(slots, changedSnapshot);
    expect(relatedIndex).toBe(0);
  });

  it('reports saved when the active snapshot exactly matches a slot, even when dirty', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);

    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, baseSnapshot, true)).toEqual({
      type: 'saved',
      slotIndex: 0,
    });
  });

  it('reports unsaved changes and the prior slot when the active snapshot differs', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const changedSnapshot = { ...baseSnapshot, tripName: 'Trip One Revised' };

    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, changedSnapshot, false)).toEqual({
      type: 'unsaved-changes',
      slotIndex: 0,
    });
  });

  it('changing tripId on a trip loaded from a slot keeps that slot as home', () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const saved = { ...baseSnapshot, meta: { uuid, createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    useSaveSlotStore.getState().saveToSlot(1, saved);
    const changed = { ...saved, tripId: '222222' };
    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, changed, false)).toEqual({ type: 'unsaved-changes', slotIndex: 1 });
  });

  it('a slot with the same label but a different uuid is not home', () => {
    const one = { ...baseSnapshot, meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null } };
    const two = { ...baseSnapshot, meta: { ...one.meta, uuid: '22222222-2222-4222-8222-222222222222' } };
    useSaveSlotStore.getState().saveToSlot(0, one);
    expect(findSlotIndexByTrip(useSaveSlotStore.getState().slots, { tripId: two.tripId, uuid: two.meta.uuid })).toBe(-1);
  });

  it('reports when there is no saved slot and preserves dirty context', () => {
    const slots = useSaveSlotStore.getState().slots;

    expect(getTripSaveStatus(slots, baseSnapshot, false)).toEqual({
      type: 'not-saved',
      hasUnsavedChanges: false,
    });
    expect(getTripSaveStatus(slots, baseSnapshot, true)).toEqual({
      type: 'not-saved',
      hasUnsavedChanges: true,
    });
  });

  it('supports slot rename with trim and fallback', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    useSaveSlotStore.getState().renameSlot(0, '  Option A  ');
    expect(useSaveSlotStore.getState().slots[0]?.label).toBe('Option A');

    useSaveSlotStore.getState().renameSlot(0, '   ');
    expect(useSaveSlotStore.getState().slots[0]?.label).toBe('Slot 1');
  });

  it('renames an empty slot label', () => {
    useSaveSlotStore.getState().renameSlot(2, '  Final Draft  ');
    expect(useSaveSlotStore.getState().labels[2]).toBe('Final Draft');
  });

  it('swaps slot contents', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    useSaveSlotStore.getState().saveToSlot(1, {
      ...baseSnapshot,
      tripId: '222222',
      tripName: 'Trip Two',
    });

    const idsBefore = useSaveSlotStore.getState().slots.map((slot) => slot?.id ?? null);
    useSaveSlotStore.getState().swapSlots(0, 1);

    expect(useSaveSlotStore.getState().slots[0]?.tripId).toBe('222222');
    expect(useSaveSlotStore.getState().slots[1]?.tripId).toBe('111111');
    expect(useSaveSlotStore.getState().slots.map((slot) => slot?.id ?? null)).toEqual([idsBefore[1], idsBefore[0], null]);
    expect(useSaveSlotStore.getState().slots.map((slot) => slot?.sortOrder ?? null)).toEqual([0, 1, null]);
  });

  it('saving to the same slot keeps the slot id', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const id = useSaveSlotStore.getState().slots[0]?.id;
    useSaveSlotStore.getState().saveToSlot(0, { ...baseSnapshot, tripName: 'Updated' });
    expect(useSaveSlotStore.getState().slots[0]?.id).toBe(id);
  });

  it('keeps a newer slot schema in place and storage after saving another slot', async () => {
    const futureSlot = { id: 'future-id', slotIndex: 0, schemaVersion: 99, label: 'Future', savedAt: '', origin: 'local', sortOrder: 0, data: baseSnapshot, futureField: 'preserved' };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [futureSlot, null, null], labels: ['Future', 'Slot 2', 'Slot 3'] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().slots[0]?.schemaVersion).toBe(99);
    useSaveSlotStore.getState().saveToSlot(1, { ...baseSnapshot, tripId: '222222' });
    expect((readPersisted(FIXTURE_KEYS.saveSlots)?.state.slots as Array<Record<string, unknown>>)[0]).toMatchObject(futureSlot);
  });

  it('keeps a newer schema slot with no data verbatim through later writes and reports unavailable schema', async () => {
    const rawFuture = { schemaVersion: 3, trip: { name: 'Future trip' }, extension: 1 };
    const valid = { id: 'valid', slotIndex: 1, schemaVersion: 2, label: 'Slot 2', savedAt: '', origin: 'local', sortOrder: 1, data: baseSnapshot };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [rawFuture, valid, null], labels: ['Future', 'Slot 2', 'Slot 3'] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const slot = useSaveSlotStore.getState().slots[0]!;
    expect(slot).not.toBeNull();
    expect(getTripSaveStatus(useSaveSlotStore.getState().slots, baseSnapshot, false)).toBeDefined();
    expect(() => computeSlotDetails(slot)).not.toThrow();
    expect(computeSlotDetails(slot)).toEqual({ unavailable: 'schema' });
    useSaveSlotStore.getState().renameSlot(1, 'Renamed');
    const stored = readPersisted(FIXTURE_KEYS.saveSlots)!.state.slots as unknown[];
    expect(JSON.stringify(stored[0])).toBe(JSON.stringify(rawFuture));
  });

  it('keeps newer schema slots label-only on rename, rejects trip rename, and allows swaps', async () => {
    const future = { id: 'future', slotIndex: 0, schemaVersion: 3, label: 'Future', savedAt: '', origin: 'local', sortOrder: 0, tripName: 'Future trip', data: baseSnapshot, extra: true };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [future, null, null], labels: ['Future', 'Slot 2', 'Slot 3'] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const store = useSaveSlotStore.getState();
    const before = store.slots[0]!.tripName;
    expect(store.renameSlotTrip(0, 'Changed')).toBe(false);
    expect(useSaveSlotStore.getState().slots[0]!.tripName).toBe(before);
    store.renameSlot(0, 'Position label');
    expect(useSaveSlotStore.getState().labels[0]).toBe('Position label');
    expect((readPersisted(FIXTURE_KEYS.saveSlots)!.state.slots as Array<Record<string, unknown>>)[0]).toMatchObject(future);
    useSaveSlotStore.getState().swapSlots(0, 1);
    expect(useSaveSlotStore.getState().slots[1]?.id).toBe('future');
    expect((readPersisted(FIXTURE_KEYS.saveSlots)!.state.slots as Array<Record<string, unknown>>)[1]).toMatchObject(future);
  });

  it('quarantines invalid and overflow slots', async () => {
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [{ bad: true }, null, null, { slotIndex: 3, data: baseSnapshot }], labels: [] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.saveSlots}`) ?? '{}');
    expect(quarantine.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'invalid-slot' }),
      expect.objectContaining({ reason: 'slot-overflow' }),
    ]));
  });

  it('does not load a slot whose document schema is newer', async () => {
    const futureMeta = { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 99, forkedFrom: null };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [{ id: 'future', slotIndex: 0, schemaVersion: 2, label: 'Future', savedAt: '', origin: 'local', sortOrder: 0, data: { ...baseSnapshot, meta: futureMeta } }, null, null], labels: [] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    expect(useSaveSlotStore.getState().loadFromSlot(0)).toBeNull();
  });

  it('quarantines a primitive slot in an otherwise current v2 record', async () => {
    const meta = { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 2, forkedFrom: null };
    const currentSlot = { id: 'slot-current', slotIndex: 1, schemaVersion: 2, label: 'Current', savedAt: '', origin: 'local', sortOrder: 1, data: { ...baseSnapshot, meta } };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [7, currentSlot, null], labels: ['Broken', 'Current', 'Slot 3'] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    const quarantine = JSON.parse(localStorage.getItem(`travel-toolkit-quarantine:${FIXTURE_KEYS.saveSlots}`) ?? '{}');
    expect(quarantine.entries).toContainEqual({ at: expect.any(String), reason: 'invalid-slot', raw: { slotIndex: 0, slot: 7 } });
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('keeps an unsupported document slot byte-for-byte through migration and later writes', async () => {
    const future = {
      id: 'future-document', slotIndex: 0, schemaVersion: 1, label: 'Future document', savedAt: 'future-time',
      origin: 'local', sortOrder: 0, tripId: '222222', tripName: 'Future trip', coupleCount: 88, costCount: 77,
      targetCurrency: 'XXX', legacyExtension: { keep: true },
      data: { ...baseSnapshot, tripId: '222222', tripName: 'Future trip', meta: { uuid: '11111111-1111-4111-8111-111111111111', createdAt: null, updatedAt: null, revision: 0, schemaVersion: 99, forkedFrom: null } },
    };
    seedPersisted(FIXTURE_KEYS.saveSlots, { slots: [future, null, null], labels: ['Future document', 'Slot 2', 'Slot 3'] }, V160_VERSIONS.saveSlots);
    await useSaveSlotStore.persist.rehydrate();
    expect(JSON.stringify((readPersisted(FIXTURE_KEYS.saveSlots)?.state.slots as unknown[])[0])).toBe(JSON.stringify(future));
    useSaveSlotStore.getState().saveToSlot(1, { ...baseSnapshot, tripId: '111112' });
    expect(JSON.stringify((readPersisted(FIXTURE_KEYS.saveSlots)?.state.slots as unknown[])[0])).toBe(JSON.stringify(future));
  });

  it('clears a slot', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    useSaveSlotStore.getState().clearSlot(0);
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('normalizes persisted state missing labels and schemaVersion', () => {
    const normalized = normalizePersistedSaveSlotState({
      slots: [
        {
          slotIndex: 0,
          tripId: '111111',
          tripName: 'Legacy Trip',
          savedAt: new Date().toISOString(),
          coupleCount: 0,
          costCount: 0,
          targetCurrency: 'USD',
          data: baseSnapshot,
        } as never,
      ],
    });

    expect(normalized.labels).toEqual(['Slot 1', 'Slot 2', 'Slot 3']);
    expect(normalized.slots[0]?.schemaVersion).toBe(SAVE_SLOT_SCHEMA_VERSION);
    expect(normalized.slots[0]?.label).toBe('Slot 1');
  });

  it('drops invalid persisted slots during normalization', () => {
    const normalized = normalizePersistedSaveSlotState({
      labels: ['A', 'B', 'C'],
      slots: [{ tripId: '123456' } as never, null, null],
    });

    expect(normalized.slots[0]).toBeNull();
    expect(normalized.labels).toEqual(['A', 'B', 'C']);
  });

  it('normalizePersistedSaveSlotState repairs a slot with a wrong-typed costs entry and logs it', () => {
    clearDataIssueLog();
    const normalized = normalizePersistedSaveSlotState({
      slots: [{
        tripId: baseSnapshot.tripId,
        tripName: baseSnapshot.tripName,
        data: { ...baseSnapshot, costs: [{ id: 'cost-1', name: 'Hotel', currency: 'USD', value: 'invalid' }] },
      } as never],
    });

    expect(normalized.slots[0]?.data.costs[0]?.value).toBe(0);
    expect(getDataIssueLog()).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'save-slots', code: 'entry-repaired', path: 'costs[0]' }),
    ]));
  });
});

describe('saveSlotStore — copies, trip rename and duplicate lookup', () => {
  const richSnapshot: TripSnapshot = {
    ...baseSnapshot,
    couples: [{ id: 'couple-a', name: 'Group A', colorIndex: 1, iconIndex: 1, sortOrder: 0 }],
    costs: [{ id: 'cost-a', name: 'Hotel', currency: 'USD', value: 100, markupOverride: null, splitType: 'subset', assignedCoupleIds: ['couple-a'], sortOrder: 0 }],
  };

  beforeEach(() => {
    resetVersionedStorageSession();
    localStorage.clear();
    useSaveSlotStore.setState({ slots: [null, null, null], labels: ['Slot 1', 'Slot 2', 'Slot 3'] });
    localStorage.clear();
    useToastStore.getState().clearToasts();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetVersionedStorageSession();
    localStorage.clear();
  });

  it('finds a slot by trip ID, optionally excluding one index', () => {
    useSaveSlotStore.getState().saveToSlot(1, baseSnapshot);
    const { slots } = useSaveSlotStore.getState();

    expect(findSlotIndexByTripId(slots, '111111')).toBe(1);
    expect(findSlotIndexByTripId(slots, '111111', 1)).toBe(-1);
    expect(findSlotIndexByTripId(slots, '999999')).toBe(-1);
  });

  it('saves a copy with a new unique 6-digit ID and a copy name', () => {
    useSaveSlotStore.getState().saveToSlot(0, richSnapshot);
    const sourceBefore = useSaveSlotStore.getState().slots[0];
    const liveId = '222222';

    const result = useSaveSlotStore.getState().saveCopyToSlot(1, richSnapshot, [liveId]);
    const { slots } = useSaveSlotStore.getState();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tripId).toMatch(/^\d{6}$/);
    expect(result.tripId).not.toBe(richSnapshot.tripId);
    expect(result.tripId).not.toBe(liveId);
    expect(slots[1]?.tripId).toBe(result.tripId);
    expect(slots[1]?.data.tripId).toBe(result.tripId);
    expect(slots[1]?.tripName).toBe('Trip One (copy)');
    expect(slots[1]?.data.tripName).toBe('Trip One (copy)');
    expect(slots[1]?.data.costs[0]?.assignedCoupleIds).toEqual(['couple-a']);
    expect(slots[1]?.data.couples).not.toBe(richSnapshot.couples);
    expect(slots[0]).toBe(sourceBefore);
    expect(richSnapshot.tripId).toBe('111111');
    expect(richSnapshot.tripName).toBe('Trip One');
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('truncates a long base name so the copy name fits the max length', () => {
    const longName = 'x'.repeat(MAX_TRIP_NAME_LENGTH);
    const result = useSaveSlotStore.getState().saveCopyToSlot(0, { ...baseSnapshot, tripName: longName }, []);
    const name = useSaveSlotStore.getState().slots[0]?.tripName ?? '';

    expect(result.ok).toBe(true);
    expect(name).toHaveLength(MAX_TRIP_NAME_LENGTH);
    expect(name.endsWith(' (copy)')).toBe(true);
  });

  it('names a copy of an unnamed trip without a leading space', () => {
    useSaveSlotStore.getState().saveCopyToSlot(0, { ...baseSnapshot, tripName: '  ' }, []);

    expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Untitled Trip (copy)');
  });

  it('does not split a surrogate pair when cutting a long name for the copy', () => {
    // 92 ASCII characters then emoji: the 93-unit cut (100 minus " (copy)") lands inside the first emoji.
    const longName = `${'x'.repeat(92)}${'😀'.repeat(5)}`;
    useSaveSlotStore.getState().saveCopyToSlot(0, { ...baseSnapshot, tripName: longName }, []);
    const name = useSaveSlotStore.getState().slots[0]?.tripName ?? '';

    expect(name).toBe(`${'x'.repeat(92)} (copy)`);
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('fails without writing when the source cannot be cloned', () => {
    const uncloneable = { ...baseSnapshot, couples: [() => {}] } as unknown as TripSnapshot;

    expect(useSaveSlotStore.getState().saveCopyToSlot(0, uncloneable, [])).toEqual({ ok: false, reason: 'validation' });
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('retries the generated ID when it collides with a taken one', () => {
    useSaveSlotStore.getState().saveToSlot(0, { ...baseSnapshot, tripId: '100000' });
    // 0 -> 100000 (slot), 0.5 -> 550000 (live), then 0.25 -> 325000.
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.5).mockReturnValueOnce(0.25);

    const result = useSaveSlotStore.getState().saveCopyToSlot(1, baseSnapshot, ['550000']);

    expect(result).toEqual({ ok: true, tripId: '325000' });
    expect(random).toHaveBeenCalledTimes(3);
  });

  it('fails without writing when no unique ID can be generated', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);

    expect(useSaveSlotStore.getState().saveCopyToSlot(0, baseSnapshot, ['100000'])).toEqual({ ok: false, reason: 'validation' });
    expect(useSaveSlotStore.getState().slots[0]).toBeNull();
  });

  it('renames the saved trip while keeping savedAt and label', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    const before = useSaveSlotStore.getState().slots[0]!;

    expect(useSaveSlotStore.getState().renameSlotTrip(0, '  Renamed  ')).toBe(true);
    const after = useSaveSlotStore.getState().slots[0]!;

    expect(after.tripName).toBe('Renamed');
    expect(after.data.tripName).toBe('Renamed');
    expect(after.savedAt).toBe(before.savedAt);
    expect(after.label).toBe(before.label);
    expect(after.tripId).toBe(before.tripId);
  });

  it('truncates renamed trip names and rejects blank names and empty slots', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);

    expect(useSaveSlotStore.getState().renameSlotTrip(0, '')).toBe(false);
    expect(useSaveSlotStore.getState().renameSlotTrip(0, '   ')).toBe(false);
    expect(useSaveSlotStore.getState().slots[0]?.tripName).toBe('Trip One');
    expect(useSaveSlotStore.getState().renameSlotTrip(1, 'Name')).toBe(false);
    expect(useSaveSlotStore.getState().slots[1]).toBeNull();

    useSaveSlotStore.getState().renameSlotTrip(0, 'y'.repeat(MAX_TRIP_NAME_LENGTH + 10));
    expect(useSaveSlotStore.getState().slots[0]?.tripName).toHaveLength(MAX_TRIP_NAME_LENGTH);
  });

  it('does not split a surrogate pair when truncating a renamed trip name', () => {
    useSaveSlotStore.getState().saveToSlot(0, baseSnapshot);
    // The limit falls between the two halves of the first emoji.
    const longName = `${'x'.repeat(MAX_TRIP_NAME_LENGTH - 1)}${'😀'.repeat(3)}`;

    expect(useSaveSlotStore.getState().renameSlotTrip(0, longName)).toBe(true);
    const { tripName, data } = useSaveSlotStore.getState().slots[0]!;

    expect(tripName).toBe('x'.repeat(MAX_TRIP_NAME_LENGTH - 1));
    expect(data.tripName).toBe(tripName);
    expect(tripName).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});
