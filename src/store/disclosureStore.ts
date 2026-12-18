import { useCallback, useState } from 'react';
import { createPersistedStore, readRecord } from '@/store/persist';
import { isRecord } from '@/lib/isRecord';
import type { DataIssue } from '@/lib/tripDocument/issues';
export type DisclosureId = 'extra-currencies' | 'route' | 'cost-breakdown';

const DISCLOSURE_IDS: readonly DisclosureId[] = ['extra-currencies', 'route', 'cost-breakdown'];

/** Most recently changed group choices kept on this device. */
export const MAX_GROUP_DISCLOSURES = 200;
/** Group cards are open until the user collapses them. */
const GROUP_DEFAULT_OPEN = true;

export interface GroupDisclosure {
  id: string;
  open: boolean;
}

interface DisclosureStore {
  open: Partial<Record<DisclosureId, boolean>>;
  /** Group choices ordered oldest to newest change; the oldest are evicted past the cap. */
  groups: GroupDisclosure[];
  setOpen: (id: DisclosureId, open: boolean) => void;
  setGroupOpen: (id: string, open: boolean) => void;
}

interface PersistedDisclosure {
  open: Partial<Record<DisclosureId, boolean>>;
  groups: GroupDisclosure[];
}

function readFixed(storedOpen: unknown): Partial<Record<DisclosureId, boolean>> {
  const source = isRecord(storedOpen) ? storedOpen : {};
  const open: Partial<Record<DisclosureId, boolean>> = {};
  for (const id of DISCLOSURE_IDS) {
    const stored = source[id];
    if (typeof stored === 'boolean') open[id] = stored;
  }
  return open;
}

function readGroups(stored: unknown, issues: DataIssue[]): GroupDisclosure[] {
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) {
    issues.push({ code: 'field-invalid', path: 'groups', action: 'defaulted' });
    return [];
  }
  // Later entries are newer, so a repeated id keeps its last position and value.
  const byId = new Map<string, boolean>();
  stored.forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '' || typeof entry.open !== 'boolean') {
      issues.push({ code: 'field-invalid', path: `groups[${index}]`, action: 'dropped' });
      return;
    }
    byId.delete(entry.id);
    byId.set(entry.id, entry.open);
  });
  const groups = Array.from(byId, ([id, open]) => ({ id, open }));
  if (groups.length > MAX_GROUP_DISCLOSURES) {
    issues.push({ code: 'groups-over-limit', path: 'groups', action: 'dropped' });
    return groups.slice(groups.length - MAX_GROUP_DISCLOSURES);
  }
  return groups;
}

export const useDisclosureStore = createPersistedStore<DisclosureStore, PersistedDisclosure>({
  id: 'disclosure',
  version: 2,
  scope: 'device-local',
  partialize: (state) => ({ open: state.open, groups: state.groups }),
  // v1 held only the fixed `open` record; group choices start empty.
  migrate: (state) => ({
    kind: 'ok',
    state: { open: readFixed(state.open), groups: [] },
    issues: [{ code: 'migrated', path: '', action: 'repaired' }],
  }),
  validate: (persisted, current) => {
    const { value: persistedRecord, issues } = readRecord(persisted);
    const open = readFixed(persistedRecord.open);
    const groups = readGroups(persistedRecord.groups, issues);
    return { value: { ...current, open, groups }, issues };
  },
}, (set) => ({
  open: {},
  groups: [],
  setOpen: (id, open) => set((state) => ({ open: { ...state.open, [id]: open } })),
  setGroupOpen: (id, open) => set((state) => {
    // Hydration drops empty ids, so never store one.
    if (id === '') return state;
    const current = state.groups.find((group) => group.id === id)?.open ?? GROUP_DEFAULT_OPEN;
    // Only a real change makes a group the newest choice.
    if (current === open) return state;
    const groups = [...state.groups.filter((group) => group.id !== id), { id, open }];
    return { groups: groups.length > MAX_GROUP_DISCLOSURES ? groups.slice(groups.length - MAX_GROUP_DISCLOSURES) : groups };
  }),
}));

export function useDisclosure(
  id: DisclosureId,
  defaultOpen: boolean,
): [boolean, (open: boolean) => void] {
  const stored = useDisclosureStore((s) => s.open[id]);
  // Resolve the default once at mount so rows never auto-open/close while the user works.
  const [fallback] = useState(defaultOpen);
  const setOpen = useDisclosureStore((s) => s.setOpen);
  const update = useCallback((value: boolean) => setOpen(id, value), [id, setOpen]);
  return [stored ?? fallback, update];
}

/** Per-group details state: open by default, remembered on this device by group id. */
export function useGroupDisclosure(groupId: string): [boolean, (open: boolean) => void] {
  const stored = useDisclosureStore((s) => s.groups.find((group) => group.id === groupId)?.open);
  const setGroupOpen = useDisclosureStore((s) => s.setGroupOpen);
  const update = useCallback((value: boolean) => setGroupOpen(groupId, value), [groupId, setGroupOpen]);
  return [stored ?? GROUP_DEFAULT_OPEN, update];
}
