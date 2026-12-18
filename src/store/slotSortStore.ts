import { createPersistedStore, readRecord, pickField } from '@/store/persist';

export const SLOT_SORTS = ['manual', 'name', 'date'] as const;
export type SlotSort = (typeof SLOT_SORTS)[number];

function isSlotSort(value: unknown): value is SlotSort {
  return SLOT_SORTS.includes(value as SlotSort);
}

interface SlotSortStore {
  sort: SlotSort;
  setSort: (sort: SlotSort) => void;
}

/** How the save panel orders its cards. A view preference only: slot positions are never rewritten. */
export const useSlotSortStore = createPersistedStore<SlotSortStore, { sort: SlotSort }>({
  id: 'slotSort',
  version: 0,
  scope: 'device-local',
  partialize: (state) => ({ sort: state.sort }),
  validate: (persisted, current) => {
    const { value, issues } = readRecord(persisted);
    const sort = pickField(value, 'sort', isSlotSort, current.sort, issues);
    return { value: { ...current, sort }, issues };
  },
}, (set) => ({
  sort: 'manual',
  setSort: (sort) => set({ sort }),
}));
