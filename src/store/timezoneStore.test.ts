import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedZone } from './timezoneStore';
import { selectDeviceTimezone, selectSyncedTimezone, useTimezoneStore } from './timezoneStore';
import { V160_TIMEZONE } from './persistedFixtures';
import { seedPersisted } from './persistTestHelpers';
import { getDataIssueLog } from '@/lib/dataIssues';
import { getStoreScopes, resetVersionedStorageSession } from './persist';

function makeZone(overrides: Partial<TrackedZone> = {}): TrackedZone {
  return {
    id: 'zone-1',
    tz: 'UTC',
    label: 'UTC',
    order: 0,
    displayMode: 'digital',
    detailLevel: 'detailed',
    showUTC: true,
    showDate: true,
    showSeconds: false,
    ...overrides,
  };
}

describe('timezoneStore', () => {
  beforeEach(() => {
    localStorage.clear();
    resetVersionedStorageSession();
    useTimezoneStore.setState({
      localTz: 'UTC',
      trackedZones: [],
    });
  });

  afterEach(() => {
    resetVersionedStorageSession();
    localStorage.clear();
  });

  it('junk tracked zones are repaired or dropped', async () => {
    seedPersisted('travel-toolkit-timezone-data', {
      localTz: '',
      trackedZones: [
        { id: 'kept', tz: 'UTC', label: null, order: Infinity, displayMode: 'other', detailLevel: 'wide', showUTC: 1, showDate: false, showSeconds: null, deletedAt: null },
        { id: 2, tz: 'Europe/Paris' },
      ],
    }, 0);

    await useTimezoneStore.persist.rehydrate();

    expect(useTimezoneStore.getState().trackedZones).toEqual([{
      id: 'kept', tz: 'UTC', label: '', order: 0, displayMode: 'digital', detailLevel: 'compact',
      showUTC: false, showDate: false, showSeconds: false, deletedAt: null,
    }]);
    expect(useTimezoneStore.getState().localTz).toBe('UTC');
    expect(getDataIssueLog()).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'store:timezone', code: 'entry-dropped', path: 'trackedZones[1]' }),
      expect.objectContaining({ source: 'store:timezone', code: 'field-invalid', path: 'trackedZones[0].label' }),
    ]));
  });

  it('v160 timezone fixture loads unchanged and a second rehydrate writes nothing', async () => {
    seedPersisted('travel-toolkit-timezone-data', V160_TIMEZONE, 0);
    await useTimezoneStore.persist.rehydrate();
    expect({ localTz: useTimezoneStore.getState().localTz, trackedZones: useTimezoneStore.getState().trackedZones }).toEqual(V160_TIMEZONE);

    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await useTimezoneStore.persist.rehydrate();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('timezone scope map is per field', () => {
    expect(getStoreScopes().timezone).toEqual({ localTz: 'device-local', trackedZones: 'sync' });
    expect(selectSyncedTimezone(useTimezoneStore.getState())).toEqual({ trackedZones: [] });
    expect(selectDeviceTimezone(useTimezoneStore.getState())).toEqual({ localTz: useTimezoneStore.getState().localTz });
  });

  it('updates local timezone', () => {
    useTimezoneStore.getState().setLocalTz('America/New_York');

    expect(useTimezoneStore.getState().localTz).toBe('America/New_York');
  });

  it('adds and removes zones by id', () => {
    const zoneA = makeZone({ id: 'a', tz: 'Europe/London', label: 'London', order: 0 });
    const zoneB = makeZone({ id: 'b', tz: 'Asia/Tokyo', label: 'Tokyo', order: 1 });

    useTimezoneStore.getState().addZone(zoneA);
    useTimezoneStore.getState().addZone(zoneB);

    expect(useTimezoneStore.getState().trackedZones.map((z) => z.id)).toEqual(['a', 'b']);

    useTimezoneStore.getState().removeZone('a');

    expect(useTimezoneStore.getState().trackedZones.map((z) => z.id)).toEqual(['b']);
  });

  it('patches only the targeted zone', () => {
    const zoneA = makeZone({ id: 'a', label: 'A', order: 0 });
    const zoneB = makeZone({ id: 'b', label: 'B', order: 1 });

    useTimezoneStore.setState({ trackedZones: [zoneA, zoneB] });

    useTimezoneStore.getState().updateZone('b', {
      label: 'Renamed B',
      displayMode: 'analog',
      showSeconds: true,
    });

    const [afterA, afterB] = useTimezoneStore.getState().trackedZones;

    expect(afterA).toMatchObject(zoneA);
    expect(afterB).toMatchObject({
      id: 'b',
      label: 'Renamed B',
      displayMode: 'analog',
      showSeconds: true,
      order: 1,
    });
  });

  it('reorders zones and rewrites order indices', () => {
    useTimezoneStore.setState({
      trackedZones: [
        makeZone({ id: 'a', order: 0 }),
        makeZone({ id: 'b', order: 1 }),
        makeZone({ id: 'c', order: 2 }),
      ],
    });

    useTimezoneStore.getState().reorderZones(['c', 'a', 'b']);

    const zones = useTimezoneStore.getState().trackedZones;

    expect(zones.map((z) => z.id)).toEqual(['c', 'a', 'b']);
    expect(zones.map((z) => z.order)).toEqual([0, 1, 2]);
  });

  it('ignores unknown ids during reorder', () => {
    useTimezoneStore.setState({
      trackedZones: [
        makeZone({ id: 'a', order: 0 }),
        makeZone({ id: 'b', order: 1 }),
      ],
    });

    useTimezoneStore.getState().reorderZones(['missing', 'b', 'a']);

    const zones = useTimezoneStore.getState().trackedZones;

    expect(zones.map((z) => z.id)).toEqual(['b', 'a']);
    expect(zones.map((z) => z.order)).toEqual([0, 1]);
  });
});
