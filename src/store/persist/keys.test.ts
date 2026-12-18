import { describe, expect, it } from 'vitest';
import { backupKey, getStorageNamespace, quarantineKey, STORAGE_KEYS, storageKey } from './keys';

describe('persistence keys', () => {
  it('STORAGE_KEYS holds the nine literal keys exactly', () => {
    expect(STORAGE_KEYS).toEqual({
      trip: 'travel-toolkit-trip-data',
      saveSlots: 'travel-toolkit-save-slots',
      settings: 'travel-toolkit-settings-data',
      timezone: 'travel-toolkit-timezone-data',
      currency: 'travel-toolkit-currency-data',
      forecast: 'travel-toolkit-forecast-data',
      disclosure: 'travel-toolkit-ui-state',
      slotSort: 'travel-toolkit-slot-sort',
      consent: 'travel-toolkit-consent-data',
    });
    expect(storageKey('trip')).toBe('travel-toolkit-trip-data');
  });

  it('backupKey and quarantineKey prefixes', () => {
    expect(backupKey('original')).toBe('travel-toolkit-backup-v1.6:original');
    expect(quarantineKey('original')).toBe('travel-toolkit-quarantine:original');
  });

  it('getStorageNamespace returns null', () => {
    expect(getStorageNamespace()).toBeNull();
  });
});
