import { createPersistedStore, pickField, readRecord } from '@/store/persist';

type DailyBreakdownView = 'table' | 'single-day';

interface ForecastStore {
  dailyBreakdownView: DailyBreakdownView;
  setDailyBreakdownView: (view: DailyBreakdownView) => void;
}

export const useForecastStore = createPersistedStore<ForecastStore, { dailyBreakdownView: DailyBreakdownView }>({
  id: 'forecast',
  version: 0,
  scope: 'device-local',
  partialize: (state) => ({ dailyBreakdownView: state.dailyBreakdownView }),
  validate: (persisted, current) => {
    const { value, issues } = readRecord(persisted);
    const dailyBreakdownView = pickField(value, 'dailyBreakdownView', (field): field is DailyBreakdownView => field === 'table' || field === 'single-day', current.dailyBreakdownView, issues);
    return { value: { ...current, dailyBreakdownView }, issues };
  },
}, (set) => ({
  dailyBreakdownView: 'table',
  setDailyBreakdownView: (dailyBreakdownView) => set({ dailyBreakdownView }),
}));
