import { createPersistedStore, readRecord } from '@/store/persist';
import type { DataIssue } from '@/lib/tripDocument/issues';

export type DisplayMode = 'analog' | 'digital';
export type DetailLevel = 'compact' | 'detailed';

export interface TrackedZone {
  id: string;
  tz: string;
  label: string;
  order: number;
  displayMode: DisplayMode;
  detailLevel: DetailLevel;
  showUTC: boolean;
  showDate: boolean;
  showSeconds: boolean;
  deletedAt?: string | null;
}

interface TimezoneStore {
  localTz: string;
  trackedZones: TrackedZone[];
  setLocalTz: (tz: string) => void;
  addZone: (zone: TrackedZone) => void;
  removeZone: (id: string) => void;
  updateZone: (id: string, patch: Partial<TrackedZone>) => void;
  reorderZones: (orderedIds: string[]) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validate(persisted: unknown, current: TimezoneStore): { value: TimezoneStore; issues: DataIssue[] } {
  const { value, issues } = readRecord(persisted);
  const localTz = typeof value.localTz === 'string' && value.localTz.length > 0
    ? value.localTz
    : current.localTz;
  if ('localTz' in value && localTz === current.localTz && value.localTz !== current.localTz) {
    issues.push({ code: 'field-invalid', path: 'localTz', action: 'defaulted' });
  }

  let trackedZones = current.trackedZones;
  if (Array.isArray(value.trackedZones)) {
    trackedZones = value.trackedZones.flatMap((entry, index) => {
      if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.tz !== 'string') {
        issues.push({ code: 'entry-dropped', path: `trackedZones[${index}]`, action: 'dropped' });
        return [];
      }
      const repair = (field: string) => issues.push({ code: 'field-invalid', path: `trackedZones[${index}].${field}`, action: 'repaired' });
      const label = typeof entry.label === 'string' ? entry.label : (repair('label'), '');
      const order = typeof entry.order === 'number' && Number.isFinite(entry.order) ? entry.order : (repair('order'), index);
      const displayMode = entry.displayMode === 'analog' || entry.displayMode === 'digital' ? entry.displayMode : (repair('displayMode'), 'digital');
      const detailLevel = entry.detailLevel === 'compact' || entry.detailLevel === 'detailed' ? entry.detailLevel : (repair('detailLevel'), 'compact');
      const showUTC = typeof entry.showUTC === 'boolean' ? entry.showUTC : (repair('showUTC'), false);
      const showDate = typeof entry.showDate === 'boolean' ? entry.showDate : (repair('showDate'), false);
      const showSeconds = typeof entry.showSeconds === 'boolean' ? entry.showSeconds : (repair('showSeconds'), false);
      return [{ ...entry, label, order, displayMode, detailLevel, showUTC, showDate, showSeconds } as TrackedZone];
    });
  } else if ('trackedZones' in value) {
    issues.push({ code: 'field-invalid', path: 'trackedZones', action: 'defaulted' });
  }
  return { value: { ...current, localTz, trackedZones }, issues };
}

export const useTimezoneStore = createPersistedStore<TimezoneStore, { localTz: string; trackedZones: TrackedZone[] }>({
  id: 'timezone',
  version: 0,
  scope: { localTz: 'device-local', trackedZones: 'sync' },
  partialize: (state) => ({ localTz: state.localTz, trackedZones: state.trackedZones }),
  validate,
}, (set) => ({
      localTz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      trackedZones: [],
      setLocalTz: (tz) => set({ localTz: tz }),
      addZone: (zone) =>
        set((state) => ({ trackedZones: [...state.trackedZones, zone] })),
      removeZone: (id) =>
        set((state) => ({
          trackedZones: state.trackedZones.filter((zone) => zone.id !== id),
        })),
      updateZone: (id, patch) =>
        set((state) => ({
          trackedZones: state.trackedZones.map((zone) =>
            zone.id === id ? { ...zone, ...patch } : zone
          ),
        })),
      reorderZones: (orderedIds) =>
        set((state) => {
          const matchedZones = orderedIds
            .map((id) => state.trackedZones.find((entry) => entry.id === id))
            .filter((zone): zone is TrackedZone => zone !== undefined);

          const reordered = matchedZones.map((zone, index) => ({
            ...zone,
            order: index,
          }));

          return { trackedZones: reordered };
        }),
}));

// These selectors return fresh objects; do not use them as React selectors without useShallow.
export const selectSyncedTimezone = (s: { trackedZones: TrackedZone[] }) => ({ trackedZones: s.trackedZones });
export const selectDeviceTimezone = (s: { localTz: string }) => ({ localTz: s.localTz });
