import { describe, expect, it } from 'vitest';
import { useConsentStore } from '@/store/consentStore';
import { useCurrencyStore } from '@/store/currencyStore';
import { useDisclosureStore } from '@/store/disclosureStore';
import { useForecastStore } from '@/store/forecastStore';
import { useSaveSlotStore } from '@/store/saveSlotStore';
import { useSlotSortStore } from '@/store/slotSortStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTimezoneStore } from '@/store/timezoneStore';
import { useTripStore } from '@/store/tripStore';
import { getStoreScopes, pickByScope } from './scopes';

describe('persisted store scopes', () => {
  it('registers the sync scope for every persisted store', () => {
    expect([
      useTripStore, useSaveSlotStore, useSettingsStore, useTimezoneStore,
      useCurrencyStore, useForecastStore, useDisclosureStore, useConsentStore, useSlotSortStore,
    ]).toHaveLength(9);
    expect(getStoreScopes()).toEqual({
      trip: 'sync',
      saveSlots: 'sync',
      settings: 'sync',
      timezone: { localTz: 'device-local', trackedZones: 'sync' },
      currency: 'device-local',
      forecast: 'device-local',
      disclosure: 'device-local',
      slotSort: 'device-local',
      consent: 'device-local',
    });
  });

  it('pickByScope separates timezone fields', () => {
    const state = { localTz: 'America/Toronto', trackedZones: [{ id: 'paris', tz: 'Europe/Paris' }] };
    expect(pickByScope('timezone', state, 'sync')).toEqual({ trackedZones: state.trackedZones });
    expect(pickByScope('timezone', state, 'device-local')).toEqual({ localTz: state.localTz });
  });
});
