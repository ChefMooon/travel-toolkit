import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useForecastStore } from './forecastStore';
import { seedPersisted } from './persistTestHelpers';
import { resetVersionedStorageSession } from './persist';

beforeEach(() => localStorage.clear());
afterEach(() => {
  useForecastStore.setState(useForecastStore.getInitialState(), true);
  localStorage.clear();
  resetVersionedStorageSession();
});

describe('forecastStore persistence', () => {
  it("defaults to 'table'", () => {
    expect(useForecastStore.getState().dailyBreakdownView).toBe('table');
  });

  it("setDailyBreakdownView('single-day') writes the v1.6.0 envelope", () => {
    useForecastStore.getState().setDailyBreakdownView('single-day');
    expect(JSON.parse(localStorage.getItem('travel-toolkit-forecast-data') ?? '{}')).toEqual({ state: { dailyBreakdownView: 'single-day' }, version: 0 });
  });

  it('rehydrate restores single-day', async () => {
    seedPersisted('travel-toolkit-forecast-data', { dailyBreakdownView: 'single-day' }, 0);
    await useForecastStore.persist.rehydrate();
    expect(useForecastStore.getState().dailyBreakdownView).toBe('single-day');
  });

  it('forecast: an invalid stored value falls back to table', async () => {
    seedPersisted('travel-toolkit-forecast-data', { dailyBreakdownView: 'calendar' }, 0);
    await useForecastStore.persist.rehydrate();
    expect(useForecastStore.getState().dailyBreakdownView).toBe('table');
  });
});
