import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTripStore } from './tripStore';
import { FIXTURE_KEYS, LEGACY_TRIP_WITH_THEME } from './persistedFixtures';
import { rateRefresh, seedPersisted } from './persistTestHelpers';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-11T12:00:00.000Z'));
  localStorage.clear();
  useTripStore.getState().resetTrip();
  useTripStore.getState().markClean();
});
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('trip metadata revision bumps', () => {
  it('each action family bumps revision by exactly 1', () => {
    const store = useTripStore.getState();
    const addCost = () => store.addCost({ name: 'Stay', currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [] });
    const actions: Array<{ setup?: () => void; action: () => void }> = [
      { action: () => store.setTripName('A') },
      { action: () => store.addCouple('A') },
      { setup: () => store.addCouple('Parents'), action: () => useTripStore.getState().renameCouple(useTripStore.getState().couples[0]!.id, 'C') },
      { setup: () => store.addCouple('Parents'), action: () => useTripStore.getState().addNonPayingTraveller(useTripStore.getState().couples[0]!.id) },
      { action: addCost },
      { setup: addCost, action: () => useTripStore.getState().editCost(useTripStore.getState().costs[0]!.id, { value: 11 }) },
      { action: () => store.addStop({ label: 'Paris' }) },
      { action: () => store.addExtraCurrency('EUR') },
      { action: () => store.setExchangeRate('EUR', 1.1) },
      { action: () => store.setTripDates('2027-01-01', '2027-01-02') },
      { action: () => store.setRegion('Asia') },
      { action: () => store.setTargetCurrency('EUR') },
      { action: () => store.setGlobalMarkup(50) },
    ];
    for (const [index, action] of actions.entries()) {
      useTripStore.getState().resetTrip();
      action.setup?.();
      useTripStore.getState().markClean();
      const revision = useTripStore.getState().meta.revision;
      action.action();
      expect(useTripStore.getState().meta.revision, `action ${index}`).toBe(revision + 1);
    }
  });

  it('an action that changes nothing does not bump', () => {
    const store = useTripStore.getState();
    const revision = store.meta.revision;
    store.setTripName(store.tripName);
    store.renameCouple('missing', 'Nobody');
    expect(useTripStore.getState().meta.revision).toBe(revision);
  });

  it('non-edit operations and repairable rehydrate do not bump', async () => {
    const store = useTripStore.getState();
    const revision = store.meta.revision;
    store.hydrateExchangeRates(rateRefresh({ EUR: 1.1 }));
    store.loadSnapshot(store.getSnapshot());
    store.resetTrip();
    store.markClean();
    store.adoptMeta({ ...useTripStore.getState().meta, revision });
    seedPersisted(FIXTURE_KEYS.trip, LEGACY_TRIP_WITH_THEME, 0);
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().meta.revision).toBe(0);
  });

  it('undo and redo each bump by 1 and move updatedAt forward', () => {
    const store = useTripStore.getState();
    store.setTripName('Edited');
    const editMeta = useTripStore.getState().meta;
    vi.setSystemTime(new Date('2026-11-11T12:01:00.000Z'));
    useTripStore.getState().undo();
    const undoMeta = useTripStore.getState().meta;
    expect(undoMeta.revision).toBe(editMeta.revision + 1);
    expect(undoMeta.updatedAt).toBe('2026-11-11T12:01:00.000Z');
    vi.setSystemTime(new Date('2026-11-11T12:02:00.000Z'));
    useTripStore.getState().redo();
    expect(useTripStore.getState().meta.revision).toBe(undoMeta.revision + 1);
    expect(useTripStore.getState().meta.updatedAt).toBe('2026-11-11T12:02:00.000Z');
  });

  it('uuid and createdAt never change across edits', () => {
    const { uuid, createdAt } = useTripStore.getState().meta;
    useTripStore.getState().setTripName('Edited');
    expect(useTripStore.getState().meta).toMatchObject({ uuid, createdAt });
  });

  it('rehydrate does not change canUndo or the history', async () => {
    const store = useTripStore.getState();
    store.setTripName('Edited');
    const before = useTripStore.getState();
    const canUndo = before.canUndo;
    const historyName = before.tripName;
    await useTripStore.persist.rehydrate();
    expect(useTripStore.getState().canUndo).toBe(canUndo);
    useTripStore.getState().undo();
    expect(useTripStore.getState().tripName).not.toBe(historyName);
  });
});
