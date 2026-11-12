import { createPersistedStore, pickField, readRecord } from '@/store/persist';
import { getAvailableCurrencies, REGION_LIST, type Region } from './types';
import { useSettingsStore } from './settingsStore';

function getInitialConverterSettings() {
  const baseCurrency = useSettingsStore.getState().preferredCurrency;
  const region = REGION_LIST.find((candidate) => getAvailableCurrencies(candidate).includes(baseCurrency)) ?? 'Europe';
  const targetCurrency = getAvailableCurrencies(region).find((currency) => currency !== baseCurrency) ?? 'USD';
  return { region, baseCurrency, targetCurrency };
}

interface CurrencyStore {
  region: Region;
  amount: string;
  baseCurrency: string;
  targetCurrency: string;
  setRegion: (region: Region) => void;
  setAmount: (amount: string) => void;
  setBaseCurrency: (currency: string) => void;
  setTargetCurrency: (currency: string) => void;
}

export const useCurrencyStore = createPersistedStore<CurrencyStore, { region: Region; amount: string; baseCurrency: string; targetCurrency: string }>({
  id: 'currency',
  version: 0,
  scope: 'device-local',
  partialize: (state) => ({ region: state.region, amount: state.amount, baseCurrency: state.baseCurrency, targetCurrency: state.targetCurrency }),
  validate: (persisted, current) => {
    const { value, issues } = readRecord(persisted);
    const picked = {
      region: pickField(value, 'region', (field): field is Region => REGION_LIST.some((region) => region === field), current.region, issues),
      amount: pickField(value, 'amount', (field): field is string => typeof field === 'string', current.amount, issues),
      baseCurrency: pickField(value, 'baseCurrency', (field): field is string => typeof field === 'string' && /^[A-Z]{3}$/.test(field), current.baseCurrency, issues),
      targetCurrency: pickField(value, 'targetCurrency', (field): field is string => typeof field === 'string' && /^[A-Z]{3}$/.test(field), current.targetCurrency, issues),
    };
    return { value: { ...current, ...picked }, issues };
  },
}, (set) => ({
  ...getInitialConverterSettings(),
  amount: '100',
  setRegion: (region) => set({ region }),
  setAmount: (amount) => set({ amount }),
  setBaseCurrency: (baseCurrency) => set({ baseCurrency }),
  setTargetCurrency: (targetCurrency) => set({ targetCurrency }),
}));
