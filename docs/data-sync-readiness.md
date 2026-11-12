# Data Sync Readiness

This document describes the browser persistence contract that a future sync implementation can build on. It does not describe a cloud service: there is no account namespace, remote merge, or cloud read/write path today.

## Sync and device-local data

All eight persisted stores are created with `createPersistedStore` from `src/store/persist/`. The scope registry is declared alongside each store and can be inspected with `getStoreScopes()`.

| Store | Scope | Persisted fields |
| --- | --- | --- |
| Trip (`trip`) | Sync | `TRIP_CONTENT_FIELDS`: `tripId`, `tripName`, `globalMarkup`, `couples`, `nonPayingTravellers`, `costs`, `stops`, `extraCurrencies`, `exchangeRates`, `region`, `targetCurrency`, `tripStartDate`, `tripEndDate`; plus trip `meta` identity. Rate provenance is part of `exchangeRates`. |
| Save slots (`saveSlots`) | Sync | `slots` and `labels`. A persisted slot contains `id`, `slotIndex`, `schemaVersion`, `label`, `savedAt`, `origin`, `sortOrder`, and `data`. Summary fields such as `tripName` and `costCount` are derived and stripped before persistence. |
| Settings (`settings`) | Sync | `themePreference`, `exportSchema`, `exportFilenamePreset`, `exportIncludeDate`, `importExchangeRateMode`, `measurementSystem`, `clockFormat`, `preferredCurrency`, `preferredRegion`, `language`, and `explicit`. |
| Timezone (`timezone`) | Per field | `trackedZones` sync; `localTz` device-local. |
| Currency (`currency`) | Device-local | `region`, `amount`, `baseCurrency`, `targetCurrency`. |
| Forecast (`forecast`) | Device-local | `dailyBreakdownView`. |
| Disclosure (`disclosure`) | Device-local | `open` disclosure preferences. |
| Consent (`consent`) | Device-local | `consentChoice`, `analyticsConsent`. |

`settings.explicit` records which settings were explicitly chosen, so a later account merge can distinguish user choices from defaults.

## Trip document, versions, and identity

The trip document stores content plus `meta`: `uuid`, `createdAt`, `updatedAt`, `revision`, `schemaVersion`, and `forkedFrom`, with optional `deletedAt`. `meta` is persisted but is not part of trip content or undo snapshots.

Three independent schema numbers are used:

| Schema | Current value | Meaning |
| --- | ---: | --- |
| `TRIP_DOC_SCHEMA_VERSION` | 2 | Normalized trip document schema, stored in `meta.schemaVersion`. |
| `SAVE_SLOT_SCHEMA_VERSION` | 2 | Persisted slot record schema, stored in each slot's `schemaVersion`. |
| `XLSX_SCHEMA_VERSION` | 2 | Workbook import/export layout schema. |

The Zustand storage envelope remains `{ state, version }`. Current envelope versions are: trip 0, save slots 1, settings 0, timezone 0, currency 0, forecast 0, disclosure 1, and consent 0. These versions are separate from the three schemas above.

When both trip references have UUIDs, identity comparison uses UUID; if either reference lacks a UUID, it falls back to `tripId`. `tripId` remains the user-editable trip label/identifier and is still subject to the existing six-digit and duplicate-label rules. A copied trip is a fork with a new UUID, creation time, revision 0, and `forkedFrom` set to its source UUID. Saving the same trip to its existing slot retains its UUID. Legacy workbook imports without a UUID receive a new UUID; valid workbook UUIDs are retained.

Trip revision and `updatedAt` advance for content edits recorded by history and for undo/redo. They do not advance for hydration, normalization repairs, rate hydration, snapshot loading, reset, or clean-state bookkeeping. Newly created trips start at revision 0 with `updatedAt: null`; legacy trip migration uses null timestamps rather than inventing migration-time timestamps.

## Save slots and rate provenance

The slot record v2 shape is `{ id, slotIndex, schemaVersion, label, savedAt, origin, sortOrder, data }`. `origin` is currently written as `local`; `local` and `cloud` are the supported origin values. `sortOrder` follows the slot's array index. Slot IDs are kept when overwriting an occupied slot, move with records when slots are swapped, and are discarded when a slot is cleared. Derived trip summary values are calculated from `data` and are not persisted.

Non-overridden exchange rates may carry `fetchedAt`, `asOf`, and `source` (`frankfurter`) in the trip document and workbook metadata. User-overridden rates remain distinguishable with `isOverridden`; they are excluded from the selected latest-rate provenance rows in XLSX export.

For newly introduced timestamp fields, an empty value is represented as `null`, including trip `createdAt`, `updatedAt`, optional deletion timestamps, and rate `fetchedAt` / `asOf`. Existing trip date fields retain their existing empty-string representation, and optional stop/cost date fields remain absent when unset.

## Deletion shape

Deletion is only prepared at the type level. `TripMeta.deletedAt`, `SaveSlot.deletedAt`, and `TrackedZone.deletedAt` are optional nullable timestamps. `Tombstone` is a type with `{ kind: 'trip' | 'slot' | 'zone', id, deletedAt }`. Current local deletion actions remove records; no tombstone records are read from or written to storage.

## Storage keys and migration protection

`src/store/persist/keys.ts` is the source of the eight localStorage keys and the `storageKey()` namespace seam. `getStorageNamespace()` currently returns `null`, so the existing keys remain unprefixed.

Before a legacy key is rewritten for migration, the storage layer creates a one-time backup at `travel-toolkit-backup-v1.6:<originalKey>`. Its JSON value contains `backedUpAt` and `raw`, where `raw` is the complete original localStorage string. To restore a whole-key backup manually, copy that `raw` string into the original key in browser DevTools' Local Storage panel. Backups are not automatically removed.

Quarantine records are stored at `travel-toolkit-quarantine:<originalKey>` as an `entries` array with timestamp, reason, and raw value. Entries are append-only and deduplicated by serialized raw value. For an entry containing a whole-key raw string, copy that string back to its original key. Invalid-slot and slot-overflow entries store `raw` as `{ slotIndex, slot }`: restore the value from `raw.slot` at index `raw.slotIndex` in the original envelope's `state.slots` array, preserving the other slots. A `slots-not-array` entry stores the original `state.slots` value directly; to restore it, replace `state.slots` in the original envelope with that `raw` value. An unreadable quarantine record is not overwritten.

Migration uses the backup before write-back and compares the original key again before replacing it; when another write changed the key, migration retries instead of overwriting that value. Unsupported newer versions are quarantined and protected from writes for the current session. Writes to a key are blocked for the session when its backup could not be written.

## Hydration and startup readers

Persisted stores register with `registerHydration()`. `whenStoresHydrated()` resolves after all registered stores report hydration complete, and `main.tsx` waits for it before activating the saved language and rendering the application.

The code locations that read stores through `getState()` and matter when reviewing startup ordering include `ExportPopover.tsx` (export settings used for initial dialog values), `SaveDataPanel.tsx` (import-rate mode when rendering the confirm dialog), `currencyStore.ts` (initial converter settings read from preferred settings), `getNewTripDefaults()` in `tripStore.ts` (new-trip defaults read from preferred settings), `main.tsx` (saved language after the hydration gate), and `i18n.ts` (settings updates during language activation/fallback). `main.tsx` is the explicit app-render gate; the other reads should be considered if startup ordering or store construction changes.

## Work required for later sync

A later sync implementation still needs to provide an account-specific namespace through `getStorageNamespace()`, define conflict and field merge policy, read and write tombstones for trips/slots/zones, and define a release policy for cleaning up migration backups. It must also add the remote account and authorization flow; none of those behaviors are implemented here.
