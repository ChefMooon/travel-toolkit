import { useCallback, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage';

export type DisclosureId = 'extra-currencies' | 'route' | 'cost-breakdown';

const DISCLOSURE_STORAGE_KEY = 'travel-toolkit-ui-state';
const DISCLOSURE_IDS: readonly DisclosureId[] = ['extra-currencies', 'route', 'cost-breakdown'];

interface DisclosureStore {
  open: Partial<Record<DisclosureId, boolean>>;
  setOpen: (id: DisclosureId, open: boolean) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export const useDisclosureStore = create<DisclosureStore>()(
  persist(
    (set) => ({
      open: {},
      setOpen: (id, open) => set((state) => ({ open: { ...state.open, [id]: open } })),
    }),
    {
      name: DISCLOSURE_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ open: state.open }),
      merge: (persistedState, currentState) => {
        const persisted = isRecord(persistedState) ? persistedState : {};
        const storedOpen = isRecord(persisted.open) ? persisted.open : {};
        const open: Partial<Record<DisclosureId, boolean>> = {};
        for (const id of DISCLOSURE_IDS) {
          const value = storedOpen[id];
          if (typeof value === 'boolean') {
            open[id] = value;
          }
        }
        return { ...currentState, open };
      },
    },
  ),
);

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
