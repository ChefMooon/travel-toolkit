export type StoreId =
  | 'trip'
  | 'saveSlots'
  | 'settings'
  | 'timezone'
  | 'currency'
  | 'forecast'
  | 'disclosure'
  | 'slotSort'
  | 'consent';

export const STORAGE_KEYS: Record<StoreId, string> = {
  trip: 'travel-toolkit-trip-data',
  saveSlots: 'travel-toolkit-save-slots',
  settings: 'travel-toolkit-settings-data',
  timezone: 'travel-toolkit-timezone-data',
  currency: 'travel-toolkit-currency-data',
  forecast: 'travel-toolkit-forecast-data',
  disclosure: 'travel-toolkit-ui-state',
  slotSort: 'travel-toolkit-slot-sort',
  consent: 'travel-toolkit-consent-data',
};

export function getStorageNamespace(): string | null {
  return null;
}

export function storageKey(id: StoreId): string {
  const namespace = getStorageNamespace();
  const key = STORAGE_KEYS[id];
  return namespace === null ? key : `${namespace}:${key}`;
}

export function backupKey(key: string): string {
  return `travel-toolkit-backup-v1.6:${key}`;
}

export function quarantineKey(key: string): string {
  return `travel-toolkit-quarantine:${key}`;
}
