# Data Sync Readiness

This document describes the browser persistence contract that a future sync implementation can build on. It does not describe a cloud service: there is no account namespace, remote merge, or cloud read/write path today.

## Sync and device-local data

All nine persisted stores are created with `createPersistedStore` from `src/store/persist/`. The scope registry is declared alongside each store and can be inspected with `getStoreScopes()`.

| Store | Scope | Persisted fields |
| --- | --- | --- |
| Trip (`trip`) | Sync | `TRIP_CONTENT_FIELDS`: `tripId`, `tripName`, `globalMarkup`, `couples`, `nonPayingTravellers`, `costs`, `stops`, `extraCurrencies`, `exchangeRates`, `region`, `targetCurrency`, `tripStartDate`, `tripEndDate`; plus trip `meta` identity. Rate provenance is part of `exchangeRates`. |
| Save slots (`saveSlots`) | Sync | `slots` and `labels`. A persisted slot contains `id`, `slotIndex`, `schemaVersion`, `label`, `savedAt`, `origin`, `sortOrder`, and `data`. Summary fields such as `tripName` and `costCount` are derived and stripped before persistence. |
| Settings (`settings`) | Sync | `themePreference`, `exportSchema`, `exportFilenamePreset`, `exportIncludeDate`, `importExchangeRateMode`, `measurementSystem`, `clockFormat`, `preferredCurrency`, `preferredRegion`, `language`, and `explicit`. |
| Timezone (`timezone`) | Per field | `trackedZones` sync; `localTz` device-local. |
| Currency (`currency`) | Device-local | `region`, `amount`, `baseCurrency`, `targetCurrency`. |
| Forecast (`forecast`) | Device-local | `dailyBreakdownView`. |
| Disclosure (`disclosure`) | Device-local | `open` fixed disclosure preferences and `groups`, an ordered list of `{ id, open }` choices for Trip Cost group cards (see below). |
| Slot sort (`slotSort`) | Device-local | `sort` view preference. |
| Consent (`consent`) | Device-local | `consentChoice`, `analyticsConsent`. |

`settings.explicit` records which settings were explicitly chosen, so a later account merge can distinguish user choices from defaults.

### Group card disclosure preferences

Each Trip Cost group card can collapse its details; groups are open by default and a collapsed choice is remembered on this device. The `disclosure` envelope is version 2: the fixed `open` record is unchanged and `groups` is an array of `{ id, open }` ordered from oldest to newest change. Version 1 migrates with its fixed values intact and an empty `groups` list, and the migration writes the usual one-time backup first.

- At most 200 group choices are kept. Setting a different value moves a group to the newest position; setting the value it already has does not. Past 200, the oldest entries are evicted and an evicted group returns to its default (open).
- The key is the group's ID. Copying a trip into a save slot keeps group IDs, so the original and the copy share a choice on this device. Importing a schema 3 workbook can recover the choice for the same IDs on the same device; older workbooks and other devices cannot.
- These are view preferences, not trip data: they are not part of the trip document, save slots, workbook bytes, revision or undo.
- Disclosure is outside the trip and save-slot Web Locks protocol and save confirmation. Two open tabs overwrite each other's choices (last writer wins). A version 1 build that reads a version 2 envelope quarantines it and blocks its writes for that storage session, and an already-open version 1 tab can overwrite version 2 without rereading it. No cross-tab protection is provided for these preferences.

## Trip document, versions, and identity

The trip document stores content plus `meta`: `uuid`, `createdAt`, `updatedAt`, `revision`, `schemaVersion`, and `forkedFrom`, with optional `deletedAt`. `meta` is persisted but is not part of trip content or undo snapshots.

Three independent schema numbers are used:

| Schema | Current value | Meaning |
| --- | ---: | --- |
| `TRIP_DOC_SCHEMA_VERSION` | 2 | Normalized trip document schema, stored in `meta.schemaVersion`. |
| `SAVE_SLOT_SCHEMA_VERSION` | 2 | Persisted slot record schema, stored in each slot's `schemaVersion`. |
| `XLSX_SCHEMA_VERSION` | 3 | Workbook import/export layout schema. |

The Zustand storage envelope remains `{ state, version }`. Current envelope versions are: trip 0, save slots 1, settings 0, timezone 0, currency 0, forecast 0, disclosure 2, slot sort 0, and consent 0. These versions are separate from the three schemas above.

When both trip references have UUIDs, identity comparison uses UUID; if either reference lacks a UUID, it falls back to `tripId`. `tripId` remains the user-editable trip label/identifier and is still subject to the existing six-digit and duplicate-label rules. A copied trip is a fork with a new UUID, creation time, revision 0, and `forkedFrom` set to its source UUID. Saving the same trip to its existing slot retains its UUID. Legacy workbook imports without a UUID receive a new UUID; valid workbook UUIDs are retained.

Trip revision and `updatedAt` advance for content edits recorded by history and for undo/redo. They do not advance for hydration, normalization repairs, rate hydration, snapshot loading, reset, or clean-state bookkeeping. Newly created trips start at revision 0 with `updatedAt: null`; legacy trip migration uses null timestamps rather than inventing migration-time timestamps.

## Save slots and rate provenance

The slot record v2 shape is `{ id, slotIndex, schemaVersion, label, savedAt, origin, sortOrder, data }`. `origin` is currently written as `local`; `local` and `cloud` are the supported origin values. `sortOrder` follows the slot's array index. Slot IDs are kept when overwriting an occupied slot, move with records when slots are swapped, and are discarded when a slot is cleared. Derived trip summary values are calculated from `data` and are not persisted.

Non-overridden exchange rates may carry `fetchedAt`, `asOf`, and `source` (`frankfurter`) in the trip document and workbook metadata. User-overridden rates remain distinguishable with `isOverridden`; they are excluded from the selected latest-rate provenance rows in XLSX export.

For newly introduced timestamp fields, an empty value is represented as `null`, including trip `createdAt`, `updatedAt`, optional deletion timestamps, and rate `fetchedAt` / `asOf`. Existing trip date fields retain their existing empty-string representation, and optional stop/cost date fields remain absent when unset.

## Deletion shape

Deletion is only prepared at the type level. `TripMeta.deletedAt`, `SaveSlot.deletedAt`, and `TrackedZone.deletedAt` are optional nullable timestamps. `Tombstone` is a type with `{ kind: 'trip' | 'slot' | 'zone', id, deletedAt }`. Current local deletion actions remove records; no tombstone records are read from or written to storage.

## Storage keys and migration protection

`src/store/persist/keys.ts` is the source of the nine localStorage keys and the `storageKey()` namespace seam. `getStorageNamespace()` currently returns `null`, so the existing keys remain unprefixed.

Before a legacy key is rewritten for migration, the storage layer creates a one-time backup at `travel-toolkit-backup-v1.6:<originalKey>`. Its JSON value contains `backedUpAt` and `raw`, where `raw` is the complete original localStorage string. To restore a whole-key backup manually, copy that `raw` string into the original key in browser DevTools' Local Storage panel. Backups are not automatically removed.

Quarantine records are stored at `travel-toolkit-quarantine:<originalKey>` as an `entries` array with timestamp, reason, and raw value. Entries are append-only and deduplicated by serialized raw value. For an entry containing a whole-key raw string, copy that string back to its original key. Invalid-slot and slot-overflow entries store `raw` as `{ slotIndex, slot }`: restore the value from `raw.slot` at index `raw.slotIndex` in the original envelope's `state.slots` array, preserving the other slots. A `slots-not-array` entry stores the original `state.slots` value directly; to restore it, replace `state.slots` in the original envelope with that `raw` value. An unreadable quarantine record is not overwritten.

Migration uses the backup before write-back and compares the original key again before replacing it; when another write changed the key, migration retries instead of overwriting that value. Unsupported newer versions are quarantined and protected from writes for the current session. Writes to a key are blocked for the session when its backup could not be written.

## Hydration and startup readers

Persisted stores register with `registerHydration()`. `whenStoresHydrated()` resolves after all registered stores report hydration complete, and `main.tsx` waits for it before activating the saved language and rendering the application.

The code locations that read stores through `getState()` and matter when reviewing startup ordering include `ExportPopover.tsx` (export settings used for initial dialog values), `SaveDataPanel.tsx` (import-rate mode when rendering the confirm dialog), `currencyStore.ts` (initial converter settings read from preferred settings), `getNewTripDefaults()` in `tripStore.ts` (new-trip defaults read from preferred settings), `main.tsx` (saved language after the hydration gate), and `i18n.ts` (settings updates during language activation/fallback). `main.tsx` is the explicit app-render gate; the other reads should be considered if startup ordering or store construction changes.

## Work required for later sync

A later sync implementation still needs to provide an account-specific namespace through `getStorageNamespace()`, define conflict and field merge policy, read and write tombstones for trips/slots/zones, and define a release policy for cleaning up migration backups. It must also add the remote account and authorization flow; none of those behaviors are implemented here.

## Cross-tab browser verification (P3)

`node scripts/verify-trip-storage-tabs.mjs [origin]` checks the trip (`travel-toolkit-trip-data`) and save-slot (`travel-toolkit-save-slots`) keys with two pages in one browser context. It imports application source modules for setup and inspection, so run it against the Vite development server; a static production build cannot serve those source modules. Record `isSecureContext` for each browser: plain non-loopback HTTP should be checked separately because Web Locks may be unavailable there.

On 2026-12-16, the Playwright Chromium 159.0.8154.6, Firefox 159.0, and WebKit 27.2 binaries launched on Windows. The verification origin was `http://127.0.0.1:5173`; `isSecureContext` was `true` and Web Locks were available in all three browsers. The full run passed 24 scenarios: two-tab conflict, newer-envelope, unavailable-locks, and rejected-lock-request for both protected keys in every browser. Competing writes remained in raw storage, local edits stayed in memory, and the expected feedback appeared. Each store used a fresh browser context. The save-before-new-trip continuation now requires the expected branch for each case: trip two-tab conflict and newer-envelope continued; unavailable-lock and rejected-lock trip writes were blocked; every save-slot case was blocked. The continuation check records the branch and verifies trip identity and revision, save-slot contents, and newly emitted success or failure feedback. Toasts are identified by ID rather than array position. A Chromium expiring-toast control passed with ID detection finding the new failure (`idDetectedFailure: true`) while the prior count-slice method missed it (`legacyCountDetectedFailure: false`). The inverted-branch control failed as intended, reporting `continued` where `blocked` was deliberately expected. Existing negative controls also behaved as intended: browser cleanup after injected work failure (`browserClosedAfterFailure: true`) passed; missing-version, cross-store leakage, one-of-three engine count, inverted trip conflict, injected destructive reset after a rejected save-slot write, and suppressed fresh failure feedback each failed at their intended assertions.

The existing workbook export remains the recovery path for unsaved trip edits: export before leaving or reloading, then re-import the workbook. An already-open older client can still overwrite data because the static app has no server-side compare-and-swap authority; coordination protects cooperating current tabs only. This run used loopback; plain non-loopback HTTP was not exercised. Playwright WebKit is not a substitute for verification on an actual Safari/iOS device.


### Workbook group identity

Both workbook layouts export schema 3, independently of the trip document and storage versions. Single-sheet identity columns are H (group ID), K (parent ID), and S (assigned group IDs); the three-sheet Party sections append group and parent IDs, and Costs appends assigned IDs after Where and Date. Keep each identity cell with its record when sorting rows. Group IDs are opaque strings; cost assignment IDs are JSON arrays. Shared costs export a blank ID cell and accept either blank or `[]` on import. The visible group and assignment names are display-only in schema 3: edits and commas do not change associations and are not counted or compared to IDs.

Missing, duplicate, dangling, repeated, malformed, or incorrectly cardinalized identity data is rejected. A markerless file carrying identity headers is rejected. Older schema 1/2 and recognized markerless files remain readable when their name references are unambiguous; ambiguous names must be distinguished in the source trip or exported from an upgraded app. Import creates an in-memory snapshot and does not rewrite existing files. Future schemas are imported best-effort only when their schema 3 identity fields pass validation.

The v1.6.1 reader accepts newer workbook bytes best-effort but ignores identity fields; duplicate names can therefore be assigned to the wrong group. Faithful round trips require a schema 3-capable reader.
