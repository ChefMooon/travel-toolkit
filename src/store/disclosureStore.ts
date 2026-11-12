import { useCallback, useState } from 'react';
import { createPersistedStore, readRecord } from '@/store/persist';
import { isRecord } from '@/lib/isRecord';

export type DisclosureId = 'extra-currencies' | 'route' | 'cost-breakdown';

const DISCLOSURE_IDS: readonly DisclosureId[] = ['extra-currencies', 'route', 'cost-breakdown'];

interface DisclosureStore {
  open: Partial<Record<DisclosureId, boolean>>;
  setOpen: (id: DisclosureId, open: boolean) => void;
}

export const useDisclosureStore = createPersistedStore<DisclosureStore, { open: Partial<Record<DisclosureId, boolean>> }>({
  id: 'disclosure',
  version: 1,
  scope: 'device-local',
  partialize: (state) => ({ open: state.open }),
  validate: (persisted, current) => {
    const { value: persistedRecord, issues } = readRecord(persisted);
    const storedOpen = isRecord(persistedRecord.open) ? persistedRecord.open : {};
    const open: Partial<Record<DisclosureId, boolean>> = {};
    for (const id of DISCLOSURE_IDS) {
      const stored = storedOpen[id];
      if (typeof stored === 'boolean') open[id] = stored;
    }
    return { value: { ...current, open }, issues };
  },
}, (set) => ({
  open: {},
  setOpen: (id, open) => set((state) => ({ open: { ...state.open, [id]: open } })),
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
