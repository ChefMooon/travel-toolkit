import type { ExportSchema, FileNamePreset } from '@/lib/xlsx/types';
import { isRecord } from '@/lib/isRecord';
import { createPersistedStore, type MigrationContext } from '@/store/persist';
import { APP_LANGUAGES, mapBrowserLanguage, type AppLanguage } from '@/i18n/languages';
import { isThemePreference, type ThemePreference } from './themePreference';
import type { Region } from './types';
import { REGION_LIST } from './types';

export type ImportRateMode = 'hybrid' | 'keep-imported' | 'refresh-live';
export type MeasurementSystem = 'metric' | 'imperial';
export type ClockFormat = '12h' | '24h';
export { APP_LANGUAGES, mapBrowserLanguage, type AppLanguage };

export const SETTINGS_FIELDS = ['themePreference','exportSchema','exportFilenamePreset','exportIncludeDate','importExchangeRateMode','measurementSystem','clockFormat','preferredCurrency','preferredRegion','language'] as const;
export type SettingsField = (typeof SETTINGS_FIELDS)[number];

interface SettingsStore {
  themePreference: ThemePreference;
  exportSchema: ExportSchema;
  exportFilenamePreset: FileNamePreset;
  exportIncludeDate: boolean;
  importExchangeRateMode: ImportRateMode;
  measurementSystem: MeasurementSystem;
  clockFormat: ClockFormat;
  preferredCurrency: string;
  preferredRegion: Region | null;
  language: AppLanguage;
  explicit: Partial<Record<SettingsField, true>>;
  setThemePreference: (preference: ThemePreference) => void;
  setExportSchema: (schema: ExportSchema) => void;
  setExportFilenamePreset: (preset: FileNamePreset) => void;
  setExportIncludeDate: (include: boolean) => void;
  setImportExchangeRateMode: (mode: ImportRateMode) => void;
  setMeasurementSystem: (system: MeasurementSystem) => void;
  setClockFormat: (format: ClockFormat) => void;
  setPreferredCurrency: (currency: string) => void;
  setPreferredRegion: (region: Region | null) => void;
  setLanguage: (language: AppLanguage) => void;
  applyResolvedLanguage: (language: AppLanguage) => void;
}

function isExportSchema(value: unknown): value is ExportSchema { return value === 'single-sheet' || value === 'three-sheet'; }
function isFileNamePreset(value: unknown): value is FileNamePreset { return value === 'tripId' || value === 'slotLabel' || value === 'tripName' || value === 'custom'; }
function isImportRateMode(value: unknown): value is ImportRateMode { return value === 'hybrid' || value === 'keep-imported' || value === 'refresh-live'; }
function isMeasurementSystem(value: unknown): value is MeasurementSystem { return value === 'metric' || value === 'imperial'; }
function isClockFormat(value: unknown): value is ClockFormat { return value === '12h' || value === '24h'; }
function isAppLanguage(value: unknown): value is AppLanguage { return APP_LANGUAGES.includes(value as AppLanguage); }
function isPreferredCurrency(value: unknown): value is string { return typeof value === 'string' && /^[A-Z]{3}$/.test(value); }
function isPreferredRegion(value: unknown): value is Region | null { return value === null || (typeof value === 'string' && REGION_LIST.includes(value as Region)); }
function browserLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const language of languages) {
    const mapped = mapBrowserLanguage(language);
    if (mapped) return mapped;
  }
  return 'en';
}

export const SETTINGS_DEFAULTS = {
  themePreference: 'light', exportSchema: 'three-sheet', exportFilenamePreset: 'tripId', exportIncludeDate: true,
  importExchangeRateMode: 'hybrid', measurementSystem: 'metric', clockFormat: '12h', preferredCurrency: 'USD',
  preferredRegion: null,
} as const;

const guards: Record<SettingsField, (value: unknown) => boolean> = {
  themePreference: isThemePreference, exportSchema: isExportSchema, exportFilenamePreset: isFileNamePreset,
  exportIncludeDate: (v) => typeof v === 'boolean', importExchangeRateMode: isImportRateMode,
  measurementSystem: isMeasurementSystem, clockFormat: isClockFormat, preferredCurrency: isPreferredCurrency,
  preferredRegion: isPreferredRegion, language: isAppLanguage,
};

function validExplicit(value: unknown): Partial<Record<SettingsField, true>> {
  const result: Partial<Record<SettingsField, true>> = {};
  if (!isRecord(value)) return result;
  for (const field of SETTINGS_FIELDS) if (value[field] === true) result[field] = true;
  return result;
}

function recordFromState(state: Record<string, unknown>, legacyThemeAdopted: boolean): Partial<Record<SettingsField, true>> {
  const result: Partial<Record<SettingsField, true>> = {};
  for (const field of SETTINGS_FIELDS) {
    const value = state[field];
    if (field === 'themePreference' && legacyThemeAdopted) { result[field] = true; continue; }
    if (!guards[field](value)) continue;
    const defaultValue: unknown = field === 'language' ? browserLanguage() : SETTINGS_DEFAULTS[field as keyof typeof SETTINGS_DEFAULTS];
    if (value !== defaultValue) result[field] = true;
  }
  return result;
}

function validate(persisted: unknown, current: SettingsStore) {
  const record = isRecord(persisted) ? persisted : {};
  const issues: import('@/lib/tripDocument/issues').DataIssue[] = [];
  const pick = <T,>(field: SettingsField, fallback: T): T => {
    if (!(field in record)) return fallback;
    const value = record[field];
    if (guards[field](value)) return value as T;
    issues.push({ code: 'field-invalid', path: field, action: 'defaulted' });
    return field === 'language' ? (record.language === undefined ? browserLanguage() : 'en') as T : fallback;
  };
  const explicit = validExplicit(record.explicit);
  if ('explicit' in record && !isRecord(record.explicit)) issues.push({ code: 'field-invalid', path: 'explicit', action: 'defaulted' });
  return { value: {
    ...current,
    themePreference: pick<ThemePreference>('themePreference', 'light'), exportSchema: pick('exportSchema', current.exportSchema),
    exportFilenamePreset: pick('exportFilenamePreset', current.exportFilenamePreset), exportIncludeDate: pick('exportIncludeDate', current.exportIncludeDate),
    importExchangeRateMode: pick('importExchangeRateMode', current.importExchangeRateMode), measurementSystem: pick('measurementSystem', current.measurementSystem),
    clockFormat: pick('clockFormat', current.clockFormat), preferredCurrency: pick('preferredCurrency', current.preferredCurrency),
    preferredRegion: pick('preferredRegion', current.preferredRegion), language: pick('language', browserLanguage()), explicit,
  }, issues };
}

export const useSettingsStore = createPersistedStore<SettingsStore, Partial<Pick<SettingsStore, SettingsField | 'explicit'>>>({
  id: 'settings', version: 0, scope: 'sync',
  partialize: (s) => ({ themePreference: s.themePreference, exportSchema: s.exportSchema, exportFilenamePreset: s.exportFilenamePreset,
    exportIncludeDate: s.exportIncludeDate, importExchangeRateMode: s.importExchangeRateMode, measurementSystem: s.measurementSystem,
    clockFormat: s.clockFormat, preferredCurrency: s.preferredCurrency, preferredRegion: s.preferredRegion, language: s.language, explicit: s.explicit }),
  validate,
  needsMigration: (state) => !isRecord(state.explicit) || !isThemePreference(state.themePreference),
  migrate: (state, _version, ctx: MigrationContext) => {
    const next = { ...state };
    let legacyThemeAdopted = false;
    if (!isThemePreference(next.themePreference)) {
      const peerTheme = ctx.peer('trip')?.theme;
      if (peerTheme === 'light' || peerTheme === 'dark') { next.themePreference = peerTheme; legacyThemeAdopted = true; }
      else next.themePreference = 'light';
    }
    if (!isRecord(next.explicit)) next.explicit = recordFromState(next, legacyThemeAdopted);
    return { kind: 'ok', state: next, issues: [] };
  },
  migrateMissing: (ctx) => {
    const theme = ctx.peer('trip')?.theme;
    return theme === 'light' || theme === 'dark' ? { themePreference: theme, explicit: { themePreference: true } } : null;
  },
}, (set) => ({
  themePreference: 'light', exportSchema: 'three-sheet', exportFilenamePreset: 'tripId', exportIncludeDate: true,
  importExchangeRateMode: 'hybrid', measurementSystem: 'metric', clockFormat: '12h', preferredCurrency: 'USD', preferredRegion: null,
  language: browserLanguage(), explicit: {},
  setThemePreference: (value) => set((s) => ({ themePreference: value, explicit: { ...s.explicit, themePreference: true } })),
  setExportSchema: (value) => set((s) => ({ exportSchema: value, explicit: { ...s.explicit, exportSchema: true } })),
  setExportFilenamePreset: (value) => set((s) => ({ exportFilenamePreset: value, explicit: { ...s.explicit, exportFilenamePreset: true } })),
  setExportIncludeDate: (value) => set((s) => ({ exportIncludeDate: value, explicit: { ...s.explicit, exportIncludeDate: true } })),
  setImportExchangeRateMode: (value) => set((s) => ({ importExchangeRateMode: value, explicit: { ...s.explicit, importExchangeRateMode: true } })),
  setMeasurementSystem: (value) => set((s) => ({ measurementSystem: value, explicit: { ...s.explicit, measurementSystem: true } })),
  setClockFormat: (value) => set((s) => ({ clockFormat: value, explicit: { ...s.explicit, clockFormat: true } })),
  setPreferredCurrency: (value) => set((s) => ({ preferredCurrency: value, explicit: { ...s.explicit, preferredCurrency: true } })),
  setPreferredRegion: (value) => set((s) => ({ preferredRegion: value, explicit: { ...s.explicit, preferredRegion: true } })),
  setLanguage: (value) => set((s) => ({ language: value, explicit: { ...s.explicit, language: true } })),
  applyResolvedLanguage: (language) => set((s) => s.language === language ? s : { language }),
}));

export function adoptLegacyTheme(theme: 'light' | 'dark'): void {
  const state = useSettingsStore.getState();
  if (state.explicit.themePreference) return;
  state.setThemePreference(theme);
}
