---
title: "Sync-Ready Persistence - Implementation Plan"
plan_profile: FULL
status: COMPLETED
verification_status: PASSED
current_phase: 22 / 22
created: 2026-11-11
last_updated: 2026-11-11
---

# Overall Plan Completion Status

* **Total Phases Completed:** 22 / 22
* **Summary of Outcome:** All 22 planned phases are complete, and independent final validation passed for the current implementation: the full test suite, type-check, production build, locale parity, and cross-store acceptance test all pass. The production build retains its existing large-chunk advisory. The optional real-browser migration check remains unrun and user-owned pending user attestation.

# Specification & Overview

### 1. Scope & Objective
- **Goal:** Make locally persisted data sync-ready: stable trip identity, honest timestamps and revisions, a slot record that can later be cloud-backed, per-field sync scope, rate provenance, and loss-proof migration of existing v1.6.0 browser data. No backend is built.
- **In-Scope:**
  1. Shared normalizer core in `src/lib/tripDocument/` used by store load, `loadSnapshot`, slot hydration and XLSX import.
  2. One persisted-store factory (`createPersistedStore`) used by all 8 stores.
  3. One trip field-list constant (`TRIP_CONTENT_FIELDS`).
  4. Trip identity metadata (`meta`: uuid, createdAt, updatedAt, revision, schemaVersion, forkedFrom) with bump rules and the fork-with-new-uuid rule.
  5. Slot model v2 (id, origin, sortOrder; data fields only; no grouped list UI).
  6. Per-field sync scope (sync versus device-local) including display preferences.
  7. Settings `explicit` set and legacy theme fold.
  8. Rate provenance (`fetchedAt`, `asOf`, `source`) kept inside the trip.
  9. Migration protection: one-time backup, quarantine, idempotent compare-and-swap write-back, newer-version protection.
  10. XLSX v2 (both layouts) with identity and provenance rows.
  11. Deletion shape (types only).
  12. Explicit hydration gate, `docs/data-sync-readiness.md`, a CHANGELOG entry.
- **Out-of-Scope:** backend, D1, OAuth, sign-in UI, first-login merge; money to integer minor units; grouped or sortable slot list UI; owner id; cloud consent; repository interface; enforcing `MAX_GROUPS` / `MAX_COST_ENTRIES` on load; any user-visible change for valid existing data other than the three flagged edge cases (Q2, Q3, Q4 below).
- **Which plan to run:** this file is the Helm (Codex) version of the approved design in `docs/archive/plans/sync-ready-persistence/sync-ready-persistence-orchestrate-plan.md`. That file has been archived and marked `SUPERSEDED`; it is the design source only and must not be run. Run only this plan.

### 2. Technical Constraints & Architecture

**Execution model (strict).** All 22 phases run strictly sequentially in the order written. No parallel groups are allowed. One worker at a time owns the checkout. Workers never edit this plan file; the orchestrator records status, evidence and phase records.

**Commands (the only checks).** `npx tsc -b` (type-check; tests are included; strict, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`), `npx vitest run` (never `npm test`, it is watch mode), `npm run build` (= `tsc -b && vite build && node scripts/prerender.mjs`), `npm run i18n:check`. Tests are colocated `*.test.ts` / `*.test.tsx` next to the code they cover (there is no `src/test/` folder and none is created). Shared fixtures live next to source: `src/store/persistedFixtures.ts`, `src/store/persistTestHelpers.ts`.

**Executor rules (apply to every phase).**
- E1. "STOP" means: make no further edits, record the fact in the phase Record, report to the orchestrator.
- E2. Existing test files may be edited only to add the new fields (`meta`, `explicit`, slot `id` / `origin` / `sortOrder`, backup or quarantine keys, provenance fields) or to follow a signature change the phase names. Never weaken or delete a content assertion to make a test pass. Where a phase names a deliberate behavior change in a test, only that named assertion may change.
- E3. Use `@/` alias imports, `import type` for type-only imports, `crypto.randomUUID()` for ids. Do not edit `src/routeTree.gen.ts`. Do not route unrelated state through `useTripStore`. No `any`.
- E4. No new user-facing strings and no locale catalog edits. If a worker believes a user-facing string is needed, STOP.
- E5. Never run `git commit`, `git push`, or any state-changing git command. Do not edit anything under `docs/plans/`.
- E6. Literal localStorage keys and the `{state, version}` envelope are frozen. `index.html` is never edited.
- E7. Every phase ends with `npx tsc -b` and `npx vitest run` green. Phases that say so also end with `npm run build` green.
- E8. A repo-wide test suite may print `[data]` warnings from the issue channel; that is expected and not a failure.
- E9. Tests that touch the new storage layer call `localStorage.clear()` in `beforeEach` and `resetVersionedStorageSession()` (added in Phase 7) in `afterEach`.
- E10. `it.todo(title)` entries created in Phase 1 are turned into real tests only in the phase that names them. Never leave a todo that a phase said to enable.

**Verified repository facts (checked against the code on 2026-11-11).** `src/store/tripRoute.ts` imports only `@/lib/dateOnly` and `./types`; `src/store/types.ts` and `src/store/tripId.ts` import nothing from stores; so `src/lib/tripDocument/` may import them. zustand 5.0.11 `persist` calls `options.onRehydrateStorage(state)` at the START of every hydrate and calls the returned function after the merged state is set; `hydrate()` runs synchronously at store creation for synchronous storage, so `hasHydrated()` is already true when `create()` returns; `persist.rehydrate()` replaces state with `set(merged, true)` which fires store subscribers (this is why Phase 13 adds the rehydrate guard); every `set` made through the creator or `api.setState` calls storage `setItem` (so `markClean()` during hydration currently rewrites the trip key; Phase 7 elides identical writes). `package.json` version is 1.6.0. `.github/copilot/` is gitignored and is not edited.

**Design decisions D1-D38 (approved; "adjusted" marks planner changes from the source plan).**
- D1 Trip metadata: `TRIP_DOC_SCHEMA_VERSION = 2` and `interface TripMeta { uuid: string; createdAt: string or null; updatedAt: string or null; revision: number (integer >= 0); schemaVersion: number; forkedFrom: string or null; deletedAt?: string or null }` in `src/store/types.ts`. `TripSnapshot` gains optional `meta?: TripMeta`.
- D2 `meta` lives in trip store state, in `partialize` and `getSnapshot()`, but NOT in `TRIP_CONTENT_FIELDS`, so it is not in `HistorySnapshot`, `snapshotOf` or `same()`; undo can never restore old metadata.
- D3 Legacy backfill: migrated working trip gets `createdAt: null, updatedAt: null, revision: 0`. Migrated slot data gets `updatedAt = slot.savedAt` when that is a valid ISO timestamp, else null. Never the migration time.
- D4 New trips (initial state, `resetTrip`, import without uuid): `{uuid: new, createdAt: now, updatedAt: null, revision: 0, forkedFrom: null}`. Creation is not an edit.
- D5 Bump rule: `bumpTripMeta(meta, now)` returns `{...meta, revision: meta.revision + 1, updatedAt: now}`. Called only (a) in the history subscriber in the branch that does `past.push(...)`, and (b) in `undo()` and `redo()`. Never on hydration, validate repairs, `hydrateExchangeRates`, `loadSnapshot`, `resetTrip`, `markClean*`, `adoptMeta`.
- D6 Undo/redo bump revision and updatedAt (Q1, approved). The two calls carry the comment `// D6: history navigation counts as an edit for sync`.
- D7 Random ids (uuid, slot id) are generated only in migration or explicit actions, never in validate or merge. Two documented exceptions: `generateTripId()` for an unusable `tripId` in `validateTripFields`, and `newUuid()` for a missing slot id when `normalizePersistedSaveSlotState` is called directly (unreachable from storage because migration guarantees ids).
- D8 `sameTrip(a, b)` in `src/lib/tripDocument/identity.ts` over `TripRef = {tripId: string; uuid?: string}`: if both have a uuid compare uuids, otherwise compare `tripId`. The fallback keeps in-memory legacy literals and mocked stores (which have no `meta`) working.
- D9 Fork rule: `saveCopyToSlot` always forks (`forkTripMeta`: new uuid, `createdAt: now`, `updatedAt: null`, `revision: 0`, `forkedFrom: source uuid`). `saveToSlot(slotIndex, snapshot)` after the duplicate-label refusal: if ANOTHER slot holds the same uuid, store a fork in the target slot; if the saved snapshot was the working trip, the working trip adopts the fork meta through `registerWorkingTripBridge({getUuid, adoptMeta})` exported by `saveSlotStore.ts` and registered by `tripStore.ts`. Load from a slot then re-save to the same slot keeps the uuid. XLSX without uuid gets a new uuid; XLSX with a valid uuid keeps it.
- D10 The 6-digit rule and duplicate-label checks stay label-based; `hasDuplicateSavedTripId` additionally ignores slots holding the SAME uuid as the live trip.
- D11 Slot model v2: `SAVE_SLOT_SCHEMA_VERSION = 2`. Persisted record `{id, slotIndex, schemaVersion, label, savedAt, origin: 'local', sortOrder, data}`; `SlotOrigin = 'local' or 'cloud'` (only 'local' written). In-memory `SaveSlot` = persisted record + derived `tripId, tripName, coupleCount, costCount, targetCurrency` + optional `deletedAt`; derived fields come from `deriveSlotSummary(data)` and are stripped by `partialize`. `label` stays persisted. `sortOrder === array index`. `id` is created when an empty slot is filled, kept when an occupied slot is overwritten, moves with the record on `swapSlots`, discarded on `clearSlot`. `isReadableSlotSchema(v)`: integer with 1 <= v <= `SAVE_SLOT_SCHEMA_VERSION`; only newer schemas are `unavailable: 'schema'`.
- D12 Slot migration v1 to v2 runs in the storage layer, is written back once: adds `id`, `origin`, `sortOrder`, runs `migrateTripDocument` on `data`, drops the five derived summary fields.
- D13 Legacy uuid coordination: the working trip and the FIRST slot with the same legacy `tripId` get the same uuid, further slots with that tripId get their own. Done with `ctx.peer(storeId)` in both directions (works for either hydration order).
- D14 `migrateTripDocument(raw, ctx)` in `src/lib/tripDocument/migrate.ts` is the single migrate-to-latest function (trip store, slots, XLSX). Three independent version numbers: `TRIP_DOC_SCHEMA_VERSION = 2` (document, in `meta`), `SAVE_SLOT_SCHEMA_VERSION = 2` (slot record), `XLSX_SCHEMA_VERSION = 2` (file layout). A document whose `meta.schemaVersion` is greater than the current one is `unsupported`.
- D15 Envelope versions stay as today: trip, settings, timezone, currency, forecast, consent = 0; saveSlots = 1; disclosure = 1. Migration need is detected from the state (`needsMigration`), not from the envelope number.
- D16 (adjusted) Factory API in `src/store/persist/`: `createPersistedStore<S, P extends object>(config, creator)` returns the real zustand hook (`create<S>()(persist(...))`) so `.persist.rehydrate() / clearStorage() / hasHydrated()` are unchanged. Config: `{id: StoreId; version: number; scope: SyncScope or per-field map; partialize; validate(persisted, current) => Normalized<S>; needsMigration?(state, envelopeVersion); migrate?(state, envelopeVersion, ctx) => MigrationResult; migrateMissing?(ctx) => state or null; onBeforeHydrate?(); onHydrated?(state); onHydrateSettled?()}`. `onBeforeHydrate` runs inside zustand's `onRehydrateStorage` start call; `onHydrated` runs on success; `onHydrateSettled` runs after `onHydrated` or after an error. (The two extra hooks are a planner addition so Phase 13 needs no factory change.) `MigrationContext = {peer(id: StoreId): Record<string, unknown> or null; now(): string; newUuid(): string}`. `MigrationResult = {kind: 'ok'; state; issues; quarantine?: {reason: string; raw: unknown}[]} or {kind: 'unsupported'; reason: string}`.
- D17 `STORAGE_KEYS: Record<StoreId, string>` and `storageKey(id)` in `src/store/persist/keys.ts` are the only place key literals live in `src` (besides tests and `index.html`). `getStorageNamespace()` returns null and is the documented future account-namespace seam. `StoreId = 'trip' | 'saveSlots' | 'settings' | 'timezone' | 'currency' | 'forecast' | 'disclosure' | 'consent'`.
- D18 (adjusted) Versioned storage `getItem` flow (custom zustand `PersistStorage`; `setItem` writes `JSON.stringify({state, version})`): (1) read raw through `rawGet`, which reports read failure separately from absence; on read failure return null and make no write; (2) absent: run `migrateMissing`, write a non-null result and return it, else return null; (3) unparseable JSON, or a non-record envelope or `state`: quarantine the raw string, `console.error`, return null; (4) envelope version greater than `config.version`: quarantine, block writes to that key for the session, return null; (5) `needsMigration` true or envelope version lower: `backupOnce`, then `migrate`; `unsupported` means quarantine, block writes, return null; `ok` means quarantine the listed items then compare-and-swap write-back (re-read raw; if it changed since step 1 restart, at most 2 retries; else write); (6) otherwise return the parsed value with NO write. Every successful read remembers the effective state in a session cache that `ctx.peer` reads. `setItem` is a no-op for blocked keys (one `writes-blocked` issue) and skips the write when the serialized string equals the current raw value (planner addition: zustand's `markClean()` during hydration would otherwise rewrite the key on every load).
- D19 Safe writes: all storage access goes through try/catch helpers returning booleans. A failed write-back leaves the old value on disk, the session continues on the migrated in-memory value and a `write-failed` issue is reported. If the backup or a quarantine write fails the live key is NOT rewritten by the migration; for quarantine failures writes to that key are blocked for the session.
- D20 Backup key `travel-toolkit-backup-v1.6:<originalKey>`, value `{"backedUpAt": ISO, "raw": "<original string>"}`; written once immediately before the first migration write of that key; never overwritten; never deleted automatically in this change.
- D21 Quarantine key `travel-toolkit-quarantine:<originalKey>`, value `{"entries": [{"at": ISO, "reason": string, "raw": unknown}]}`; append-only, deduped by `JSON.stringify(raw)`, no cap; an existing unreadable quarantine record is never overwritten (the call returns false). Used for unparseable or newer whole keys, invalid slots (today silently dropped), slots beyond `MAX_SAVE_SLOTS`. Slots with a NEWER slot schema are kept in place (visible as "unavailable: schema", user can still clear them).
- D22 `src/store/persist/hydration.ts` exports `registerHydration(store)`, `areStoresHydrated()`, `whenStoresHydrated(): Promise<void>`. `main.tsx` awaits `whenStoresHydrated()` before `activateLanguage` and render. Storage stays synchronous so this resolves in a microtask.
- D23 Normalizer layout (`src/lib/tripDocument/`, imports no store modules): `fields.ts` (`TRIP_CONTENT_FIELDS`, `TripContent`, `pickTripContent`), `issues.ts` (`DataIssue`, `Normalized<T>`), `dates.ts`, `structure.ts` (`normalizeTripStructure`), `validateFields.ts` (`validateTripFields`, `normalizeExchangeRates`, `hasRequiredTripShape`), `index.ts` (`normalizeTripDocument`). Full validation runs only at load boundaries (store merge, slot hydration, `loadSnapshot`, XLSX). `sanitizeSnapshot` uses only structure logic and keeps its key-order choreography; it never reports issues.
- D24 (adjusted) Field validation: repair or drop plus report, never truncate to limits. Kept records are copied with a spread and only the repaired fields are reassigned, so unknown keys on kept entries and original key order survive. couples: drop non-records or missing string `id`; `name` non-string becomes `''`; `colorIndex` / `iconIndex` not an integer 1..10 become 1; `sortOrder` non-finite becomes the index. nonPayingTravellers: drop non-records or missing string `id`; `label` / `coupleId` non-string become `''`. costs: drop non-records or missing string `id`; `name` non-string `''`; `currency` non-string or empty becomes the document's validated `targetCurrency`; `value` numeric string becomes Number, other non-finite becomes 0; `markupOverride` not a finite number becomes null; `splitType` not in the set becomes 'shared'; `assignedCoupleIds` becomes the string-filtered array or `[]`; `sortOrder` non-finite becomes the index; `type` not string or null is removed. exchangeRates: drop non-records, empty or non-string `currency`, `rateToUSD` not a finite number greater than 0; `isOverridden` is coerced to `=== true` only when the key is present and not a boolean (an absent key stays absent); a duplicate currency keeps the first VALID entry; no uppercasing. Scalars: `tripId` number becomes String, other non-string becomes `generateTripId()`; `tripName` non-string `''`; `globalMarkup` non-finite becomes the fallback; `region` not in `REGION_LIST` becomes the fallback; `targetCurrency` non-string or empty becomes the fallback. A container of the wrong type (for example `couples: 'x'`) becomes the fallback value with a `field-invalid` issue. A MISSING field takes the caller's fallback, except the four structure fields (`stops`, `extraCurrencies`, `tripStartDate`, `tripEndDate`) which are never taken from the fallback (missing means empty, exactly as today). Unknown top-level keys are dropped except `meta`. Issue codes: `field-invalid` (action defaulted or repaired), `entry-dropped` (dropped, path like `couples[1]`), `entry-repaired` (repaired, path like `costs[2]`).
- D25 `src/lib/dataIssues.ts`: `reportDataIssues(source, issues)` does `console.warn('[data]', source, issue)` once per (source, code, path) per session and appends that newly warned issue to an in-memory log (cap 200, oldest dropped) readable via `getDataIssueLog()`; `clearDataIssueLog()` clears the log and the once-per-session memory (tests).
- D26 Canonical empty date is `null` for all NEW fields (`createdAt`, `updatedAt`, `deletedAt`, rate `fetchedAt` / `asOf`). Existing persisted fields keep `''` (trip dates) and absent keys (stop/cost dates). Bridge helpers `dateOrNull(v)` and `dateFromNull(v)` in `dates.ts`; `isIsoTimestamp(v)` also lives there.
- D27 `snapshotsEqual` compares a projection: `sanitizeSnapshot` output with `meta` removed and `fetchedAt` / `asOf` / `source` removed from each rate. `sanitizeSnapshot` itself keeps `meta`, re-added as the very last key.
- D28 Settings `explicit: Partial<Record<SettingsField, true>>` is persisted next to the 10 values. Every public setter marks its field. Migration of existing data marks a field explicit when its stored value is valid and differs from the static default (language: differs from `browserLanguage()`); a legacy trip theme counts as explicit. New `applyResolvedLanguage(language)` does not mark. The `onRehydrateStorage` theme write-back is removed. Static theme default is 'light' (deliberate change: defaults are no longer written to storage on load).
- D29 Settings `migrate` / `migrateMissing` read the legacy trip theme through `ctx.peer('trip')`. Trip `migrate` calls `adoptLegacyTheme(theme)` (exported by `settingsStore.ts`; no-op when a theme is already explicit) before the `theme` key is stripped. No direct `window.localStorage` remains in `settingsStore.ts`.
- D30 Timezone split is logical: same key and envelope `{localTz, trackedZones}`; scope map `{localTz: 'device-local', trackedZones: 'sync'}`; selectors `selectSyncedTimezone` / `selectDeviceTimezone`; `TrackedZone` gains optional `deletedAt?: string or null` (never written).
- D31 `src/store/persist/scopes.ts` registry filled by the factory, with `pickByScope(id, state, scope)`. The table is below; a unit test pins it.
- D32 `ExchangeRate` gains optional `fetchedAt?: string or null`, `asOf?: string or null`, `source?: RateSource or null`, `RateSource = 'frankfurter'`. Absent means unknown; no backfill. Written only by `hydrateExchangeRates` on non-overridden rates. New signature `hydrateExchangeRates(refresh: RateRefresh)` with `RateRefresh = {rates: Record<string, number>; fetchedAt: string; updatedAt: string; source?: RateSource}`; `source` defaults to 'frankfurter', `asOf = updatedAt or null`. `CostSummary` passes `tripRatesQuery.data` whole; `fetchCurrencySnapshot` is unchanged.
- D33 XLSX v2: `XLSX_SCHEMA_VERSION = 2`. Nine label/value rows in this order: `Trip UUID`, `Created At`, `Updated At`, `Revision`, `Document Schema`, `Forked From`, `Rates Fetched At`, `Rates Source`, `Rates As Of`. Single-sheet: rows 10-18 (0-indexed), columns A:B; row 9 stays the optional Extra Currencies row; the parser finds labels by scanning column A rows 10-40. Three-sheet Summary: directly after the date and optional Extra Currencies rows, before the blank row and `Exchange Rates`. Global provenance on export = values of the non-overridden rate with the latest `fetchedAt` (else empty cells); on import it is applied to every non-overridden rate. No per-rate columns. Cells `T:V` (rates), `X:Y` (cost links) and `AA:AE` (stops) are unchanged.
- D34 XLSX schema cell: missing or non-numeric is 1; 1 or 2 normal; greater than 2 is best-effort import plus a warning and an issue report.
- D35 `validate.ts` stays the stricter wrapper (id regeneration, clamps, limits, warnings) but reuses core `normalizeTripDates` and `normalizeExchangeRates`, then runs `migrateTripDocument` and `normalizeTripStructure` as a final pass; final-pass issues go to `reportDataIssues('xlsx-import', ...)`, not to `warnings`.
- D36 `importedTripGuard` stores a guard token = `meta.uuid` (falling back to `tripId` when there is no meta). After an import the guard is set only when a slot holds the same uuid (Q3).
- D37 Deletion shape is types only: `deletedAt?: string or null` on `TripMeta`, `SaveSlot`, `TrackedZone`, plus the documented `Tombstone = {kind: 'trip' or 'slot' or 'zone'; id: string; deletedAt: string}` in `meta.ts`. Nothing reads or writes it.
- D38 Trip store sets a module flag `hydrating` around persist hydration (via `onBeforeHydrate` / `onHydrateSettled`); the history subscriber returns early while it is set, so `persist.rehydrate()` never records history or bumps metadata.

**Planner adjustments to the source plan (all verified against code; none changes an approved design decision).** (a) Tests and fixtures are colocated, not under `src/test/`. (b) D18 gains identical-write elision and read-failure signalling; unparseable data also logs `console.error` (existing `theme.test.tsx` expects an error report for malformed settings). (c) D16 gains `onBeforeHydrate` / `onHydrateSettled`. (d) D24 details tightened as listed. (e) `same()` in `tripStore.ts` stays a hand-written per-field comparison table typed as a mapped type over `TripContentField` (compile-time exhaustive); it is NOT replaced by a loop because `exchangeRates` uses a different comparison. (f) `safeStorage.ts` is not re-implemented; it is deleted in Phase 21. (g) The shared `isRecord` excludes arrays (same body as `tripRoute.ts`); the array-accepting local copies in `settingsStore.ts` and `disclosureStore.ts` are removed in Phases 8 and 9 (outcome-equivalent: an array there already produced defaults). (h) `migrateLegacyThemePreferenceBeforeTripCleanup` and its `tripStore.ts` call are removed in Phase 9 because settings migration reads the trip key itself. (i) `src/routes/__root.tsx` line 158 `activateLanguage(language)` is a second startup caller and must pass `'startup'` so it does not mark `language` explicit. (j) `theme.test.tsx` test "uses and stores Light when no site preference or valid legacy theme exists" asserts the removed write-back and is changed in Phase 9. (k) Slots move onto the factory with the v1 data model first (Phase 15), then the v2 model (Phase 16), then the fork rule (Phase 17). (l) XLSX import raw metadata is one field `rawMeta` (the source plan's separate `rawRateProvenance` is folded into it). (m) The three-sheet nine-row block makes two existing assertions in `src/lib/xlsx/__tests__/extraCurrencies.test.ts` stale; Phase 19 updates exactly those. (n) The source plan's "brief ACCEPTANCE list" is not reproduced in it; Phase 22 maps the in-scope items 1-11 to named tests instead.

**Sync-scope table (D31).**

| Store (key) | Scope |
| --- | --- |
| trip (`travel-toolkit-trip-data`) | sync |
| saveSlots (`travel-toolkit-save-slots`) | sync (slots and labels) |
| settings (`travel-toolkit-settings-data`) | sync (all 10 values and `explicit`, including display preferences) |
| timezone (`travel-toolkit-timezone-data`) | `trackedZones` sync; `localTz` device-local |
| currency (`travel-toolkit-currency-data`) | device-local |
| forecast (`travel-toolkit-forecast-data`) | device-local |
| disclosure (`travel-toolkit-ui-state`) | device-local |
| consent (`travel-toolkit-consent-data`) | device-local |

**Version numbers.** Document `TRIP_DOC_SCHEMA_VERSION = 2`; slot record `SAVE_SLOT_SCHEMA_VERSION = 2`; file layout `XLSX_SCHEMA_VERSION = 2`; envelope versions as in D15.

**Overlap guardrail (incidental).** The existing plan `docs/plans/site-internationalization/site-internationalization-plan.md` is IN_PROGRESS (FULL, verification PARTIAL) and shares `src/i18n.ts` (`activateLanguage`), `src/main.tsx` and the `language` field of `src/store/settingsStore.ts` with Phases 8 and 9 of this plan. The overlap is incidental (different goal). Rules: in those phases change ONLY what the phase text lists; keep `activateLanguage(language)` backward compatible (new optional second parameter whose default preserves today's behavior); do not edit that plan; before the first phase that touches `src/i18n.ts`, `src/main.tsx`, `src/routes/__root.tsx` or `src/store/settingsStore.ts` (Phase 8, then again in Phase 9) run `git status --short -- src/i18n.ts src/main.tsx src/routes/__root.tsx src/store/settingsStore.ts` and STOP if any of those files shows changes that the Phase Records of this plan do not list as made by this plan.

### 3. Roles & Delegation

| Role | Agent or session | Model | Responsibility |
| --- | --- | --- | --- |
| Planner | pace-helm (Claude Code) with user | sonnet-5.5 (high effort) for this draft; design by fable-5.2 in the source plan | Plan authoring, scope ownership, design decisions D1-D38. |
| Implementer | Codex worker agent spawned with `collaboration.spawn_agent` (`fork_turns: none`) | gpt-6-luna (reasoning_effort: medium) | One phase per worker, strictly sequential; implements the phase tasks and reports evidence. |
| Validator | Codex final-validation worker (`collaboration.spawn_agent`) | gpt-6-luna (reasoning_effort: medium) | Final validation against this plan per `helm-implement-final-validation`; does not implement fixes. |

The orchestrator is the Codex session running `$orchestrate-implementation`; it must run on gpt-6-luna and must never spawn gpt-6-astra. Parallel workers are not used anywhere in this plan.

### 4. Decisions & Change Log

| Decision | Source and date | Supersedes | Affected scope or acceptance criteria |
| --- | --- | --- | --- |
| Brainstorm decisions: one shared seam with fixed data shapes; slots keep ids, origin and sortOrder as data fields only (no grouped list UI); sync scope split including display preferences; exchange rates stay in the trip with provenance; the normalizer preserves behavior and adds safety checks; migration protection is full (backup, quarantine, idempotent write-back); fork-with-new-uuid rule; `updatedAt` changes only on real edits plus a revision counter, metadata kept outside undo. | user, brainstorm, 2026-11-10 | None | Scope, D1-D38. |
| Planner design decisions D1-D38 (listed in section 2) approved as a set by the user with the planner's defaults for the open questions. | user approval, 2026-11-10 | None | Section 2 and every phase that cites a D-number. |
| Outcomes of the open questions: Q1 undo and redo bump revision and updatedAt. Q2 editing the 6-digit tripId keeps the same trip (user-visible; quick save overwrites its home slot with the new label). Q3 an old XLSX whose tripId matches a slot becomes a separate trip (no overwrite guard). Q4 newer-version stored data is quarantined with a console warning only (no UI). Q5 a newer XLSX schema is imported best-effort with a warning. Q6 rollback to v1.6.0 is acceptable as described (trip key works, meta dropped then re-adopted; v2 slots show "unsupported save" until roll-forward; backup keys allow manual restore). Q7 a stored value equal to the default is treated as not explicitly set. Q8 backups are never auto-deleted in this change. Q9 the timezone split is logical (per-field scope, same key). Q10 D1 columns must allow NULL (legacy `createdAt` and working-trip `updatedAt` are null). | user approval, 2026-11-10 | None | D6, D9, D10, D21, D28, D30, D33, D34, Phases 9, 10, 12, 13, 16, 18, 20. |
| Retarget the plan to Codex execution with `gpt-6-luna` workers and the Helm FULL profile; phases split so each fits one medium-effort literal worker (22 phases); conditional steps resolved or turned into explicit STOP rules. | user, 2026-11-11 | The source plan's 15-phase layout and parallelism section | Phase structure, Section 3. |
| The source plan was archived to `docs/archive/plans/sync-ready-persistence/sync-ready-persistence-orchestrate-plan.md` and marked `SUPERSEDED` so agents looking for active plans do not pick it up; it is the design source only. Run only this plan. | user, 2026-11-11 | None | Section 1. |
| Planner adjustments (a) to (n) in section 2 (colocated tests, identical-write elision, factory hooks, `same()` mapped table, theme handling, `__root.tsx` startup call, XLSX layout test updates, slots-on-factory-first ordering). | planner, verified against code, 2026-11-11 | Corresponding source-plan steps | Phases 1, 4, 6, 7, 9, 13, 15, 16, 19, 21, 22. |
| Overlap with `site-internationalization-plan.md` is incidental; the guardrail in section 2 applies to Phases 8 and 9. | planner, 2026-11-11 | None | Phases 8, 9. |

**Open decisions.** None are blocking. Non-blocking notes the user should know: (N1) two tabs opening at the exact first migration can still race; compare-and-swap narrows the window but localStorage has no atomic compare-and-swap, and a stale v1.6.0 tab can strip `meta` (re-migration recovers the uuid only when a slot holds the trip). (N2) The slot details drawer already prints `Version <schemaVersion>`; migrated slots will read "Version 2" (no new string). (N3) `adoptLegacyTheme` applies the legacy trip theme when the settings theme is not explicit; the old code ignored the legacy theme whenever any theme was stored. v1.6.0 already strips the trip `theme`, so this only affects data older than the settings store. (N4) Newer-schema slots are written back with any missing display fields added (existing fields are never removed or changed). (N5) Alternative XLSX three-sheet placement (nine rows after the rate table) would avoid two test edits but was not chosen because D33 was approved as written. (N6) Fixture and issue-log console output (`[data]` warnings) appears in test runs.

---

# Execution Plan & Handoffs

## Phase 1: Revalidation, fixtures and characterization tests
- **Status:** COMPLETED
- **Objective:** Confirm a clean starting point, then freeze v1.6.0 persisted-data behavior with fixtures and tests before any source change. No non-test source file changes.
- **Exit Deliverable:** `src/store/persistedFixtures.ts` and `src/store/persistTestHelpers.ts`, reused by Phases 4, 5, 8-10, 12, 13, 15, 16, 22; the `it.todo` titles listed in the Phase Record.

### Tasks
- [x] Run `git status --short`. The only output lines must be `?? docs/plans/sync-ready-persistence/` and `?? docs/archive/` (the archived design-source plan). If any other entry appears (especially a modified tracked file), STOP. Run `git branch --show-current` and record it.
- [x] Open `package.json` and confirm `"version": "1.6.0"`. If different, STOP and report the actual version.
- [x] Confirm `src/lib/tripDocument` and `src/store/persist` do not exist (`ls`). If either exists, STOP.
- [x] Create `src/store/persistTestHelpers.ts` exporting `seedPersisted(key: string, state: unknown, version: number): void` (writes `JSON.stringify({state, version})` with `localStorage.setItem`) and `readPersisted(key: string): {state: Record<string, unknown>; version: number} | null` (parses, null when absent).
- [x] Create `src/store/persistedFixtures.ts` exporting `FIXTURE_KEYS` (the 8 literal keys by StoreId name) and `V160_VERSIONS = {trip: 0, saveSlots: 1, settings: 0, timezone: 0, currency: 0, forecast: 0, disclosure: 1, consent: 0}`, plus these v1.6.0 `state` objects (exact shape each store persists today):
  - `V160_TRIP`: tripId '123456', tripName 'Spring in Europe', globalMarkup 40; couples c1 'Rivera family' (colorIndex 1, iconIndex 1, sortOrder 0) and c2 'Okafor pair' (2, 2, 1); nonPayingTravellers n1 'Sam' coupleId c1; costs k1 Hotel EUR 400 shared type 'accommodation' location {kind 'stop', stopId 's1'}, k2 Train EUR 90 markupOverride 10 subset assigned [c1] type 'trains' location {kind 'leg', fromStopId 's1', toStopId 's2'}, k3 Souvenir JPY 3000 individual assigned [c2] type null date '2027-05-03' (all with markupOverride null unless stated, sortOrder 0,1,2); stops s1 Paris code CDG 2027-05-01 to 2027-05-04 and s2 Rome code FCO 2027-05-04 to 2027-05-08 (keys in order id, label, code, arriveDate, departDate); extraCurrencies ['JPY','THB']; exchangeRates EUR 1.1 isOverridden false, JPY 0.0065 isOverridden true, THB 0.028 isOverridden false; region 'Europe'; targetCurrency 'EUR'; tripStartDate '2027-05-01'; tripEndDate '2027-05-08'. Key order exactly: tripId, tripName, globalMarkup, couples, nonPayingTravellers, costs, stops, extraCurrencies, exchangeRates, region, targetCurrency, tripStartDate, tripEndDate.
  - `V160_SLOTS`: `{slots: [slot0, slot1, null], labels: ['Slot 1','Weekend','Slot 3']}`. Each slot has keys slotIndex, schemaVersion 1, label, tripId, tripName, savedAt '2026-11-01T10:00:00.000Z', coupleCount, costCount, targetCurrency, data. slot0 label 'Slot 1', same tripId '123456' as the working trip but different content (tripName 'Spring in Europe (saved)', costs only k1). slot1 label 'Weekend', tripId '654321', tripName 'Autumn in Asia', region 'Asia', targetCurrency 'JPY', one couple, no costs, no stops. Every `data` object must be a fixed point of `sanitizeSnapshot`: include `stops` (array), `tripStartDate` and `tripEndDate` (strings, '' when unset), and include `extraCurrencies` only when non-empty.
  - `V160_SETTINGS`: all 10 values non-default: themePreference 'dark', exportSchema 'single-sheet', exportFilenamePreset 'tripName', exportIncludeDate false, importExchangeRateMode 'keep-imported', measurementSystem 'imperial', clockFormat '24h', preferredCurrency 'EUR', preferredRegion 'Europe', language 'fr-CA'.
  - `V160_TIMEZONE`: localTz 'America/Toronto', trackedZones two zones with keys id, tz, label, order, displayMode, detailLevel, showUTC, showDate, showSeconds.
  - `V160_CURRENCY` {region 'Asia', amount '250', baseCurrency 'EUR', targetCurrency 'JPY'}; `V160_FORECAST` {dailyBreakdownView 'single-day'}; `V160_CONSENT` {consentChoice 'accepted', analyticsConsent true}; `V160_DISCLOSURE` {open: {route: true}}.
- [x] In the same file export `LEGACY_*` fixtures: `LEGACY_TRIP_WITH_THEME` (V160_TRIP content plus `theme: 'dark'`, without `stops`, `extraCurrencies`, `tripStartDate`, `tripEndDate`); `LEGACY_SLOTS_NO_LABELS` (slots array whose items have no `schemaVersion`, no `labels` key, and one `data` containing `theme: 'dark'`); `LEGACY_SETTINGS_LANGUAGE_ONLY` ({language: 'fr-CA'}); `LEGACY_TRIP_THEME_ONLY` ({...V160_TRIP, theme: 'dark'}) for the case where the settings key is absent.
- [x] In the same file export `CORRUPT_*` fixtures: `CORRUPT_TRIP_COUPLES_STRING` (V160_TRIP with `couples: 'x'`); `CORRUPT_TRIP_RATES` (V160_TRIP with `exchangeRates: [{currency: 5, rateToUSD: 'a'}, null, {currency: 'EUR', rateToUSD: 1.1}]`); `CORRUPT_TRIP_COSTS` (V160_TRIP with `costs: [null, 7, {id: 'c1', value: '12', assignedCoupleIds: 'x'}]`); `CORRUPT_SLOTS` (`slots: [slot with schemaVersion 99, slot lacking data, valid slot, valid fourth slot]`, labels default); `CORRUPT_RAW = '{broken'`; `CORRUPT_TRIP_ENVELOPE_99` (`{state: V160_TRIP, version: 99}`).
- [x] Create `src/store/persistedData.characterization.test.ts`. Reset in `afterEach`: `localStorage.clear()`, then for each touched store restore defaults (trip: `resetTrip()` and `markClean()`; save slots: `setState({slots: [null, null, null], labels: ['Slot 1','Slot 2','Slot 3']})`; every other store: `store.setState(store.getInitialState(), true)`), then `localStorage.clear()` again. Tests (all real, all expected green on current code): for each of the 8 stores, seed the V160 fixture with `seedPersisted`, `await store.persist.rehydrate()`, assert the store's persisted fields deep-equal the fixture (trip: `getSnapshot()` equals `V160_TRIP`; slots: `{slots, labels}` equals `V160_SLOTS`); 'working trip reports unsaved-changes at slot 0' (`getTripSaveStatus(slots, getSnapshot(), isDirty)` equals `{type: 'unsaved-changes', slotIndex: 0}`); legacy trip strips `theme` and gains `stops: []`, `extraCurrencies: []`, dates '' with all other content equal; legacy slots get default labels, `schemaVersion` 1 and no `theme` in data; legacy settings keep `language` 'fr-CA' with other fields default; with the settings key absent and `LEGACY_TRIP_THEME_ONLY` seeded in the trip key, `await useSettingsStore.persist.rehydrate()` yields `themePreference` 'dark'; 'unparseable value for each of the eight keys does not throw' (spy `console.error` with `mockImplementation(() => {})`, set the raw string `'{broken'` on each key, `await store.persist.rehydrate()` resolves).
- [x] Add the pinned-JSON test 'slot data JSON is pinned': call `normalizePersistedSaveSlotState(V160_SLOTS)` (exported from `saveSlotStore.ts`) and assert `JSON.stringify(result.slots[0]?.data)` equals a string literal. Capture the literal this way: write the test first with `toBe('')`, run `npx vitest run src/store/persistedData.characterization.test.ts`, copy the received string from the failure message into the test as the literal, re-run until green.
- [x] In the same test file add exactly these `it.todo` entries (no bodies): 'trip: couples stored as a string load without throwing'; 'trip: malformed exchange rate entries are dropped individually'; 'trip: malformed costs keep their repairable entries'; 'trip: a newer envelope is left untouched and later writes are blocked'; 'trip: an unparseable value is quarantined and defaults load'; 'saveSlots: a slot with schema 99 stays in place and in storage'; 'saveSlots: an invalid slot is quarantined'; 'saveSlots: a slot beyond the slot limit is quarantined'; 'saveSlots: an unparseable value is quarantined and defaults load'; 'settings: an unparseable value is quarantined and defaults load'; 'timezone: an unparseable value is quarantined and defaults load'; 'currency: an unparseable value is quarantined and defaults load'; 'forecast: an unparseable value is quarantined and defaults load'; 'consent: an unparseable value is quarantined and defaults load'; 'disclosure: an unparseable value is quarantined and defaults load'.
- [x] Create `src/store/forecastStore.test.ts`: defaults to 'table'; `setDailyBreakdownView('single-day')` writes `{state: {dailyBreakdownView: 'single-day'}, version: 0}` to `travel-toolkit-forecast-data`; seeding and `rehydrate()` restores 'single-day'; plus `it.todo('forecast: an invalid stored value falls back to table')`. Reset the store in `afterEach` as above.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Start state confirmed: only `docs/plans/sync-ready-persistence/` and `docs/archive/` untracked, version 1.6.0, new folders absent | Mandatory | `git status --short` output quoted; `grep -n '"version"' package.json` | PASS: clean status contained only ?? docs/archive/ and ?? docs/plans/sync-ready-persistence/; branch dev/cf-prep; version 1.6.0; both directories absent. |
| Fixtures and helpers exist; all 8 V160 stores load unchanged | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts` (tests named in the tasks pass) | PASS: focused tests, 18 passed, 16 todo across characterization and forecast. |
| Pinned slot JSON test is green with a hard-coded literal | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts -t "slot data JSON is pinned"` | PASS: focused pinned JSON test, 1 passed. |
| The 16 `it.todo` titles (15 in the characterization file, 1 in forecastStore.test.ts) are listed in the Phase Record | Mandatory | Review of the Phase Record against the task list | PASS: 16 titles listed in phase record. |
| No non-test source file changed | Mandatory | `git status --short` lists only `src/store/persistedFixtures.ts`, `src/store/persistTestHelpers.ts`, `src/store/persistedData.characterization.test.ts`, `src/store/forecastStore.test.ts` (plus the untracked `docs/plans/sync-ready-persistence/` and `docs/archive/` folders) | PASS: git status contained only four specified files and the two pre-existing documentation folders. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 131 files, 1,425 passed, 16 todo. Earlier default runs timed out; earlier one-worker run had intermittent TripPrintView focus failure. |

### Scope & Diff Guardrails
- Only the four new files above may appear in the diff. No edit to any existing file.

### Phase Record
- **Artifacts created/modified:** Four new files: persistedFixtures.ts, persistTestHelpers.ts, persistedData.characterization.test.ts, forecastStore.test.ts in src/store.
- **Decisions/deviations:** Legacy missing stops cause dangling cost locations to be stripped by existing normalization; characterization reflects observed behavior.
- **Next-phase context:** Fixtures available for downstream phases. Pending test titles: it.todo('trip: couples stored as a string load without throwing');; it.todo('trip: malformed exchange rate entries are dropped individually');; it.todo('trip: malformed costs keep their repairable entries');; it.todo('trip: a newer envelope is left untouched and later writes are blocked');; it.todo('trip: an unparseable value is quarantined and defaults load');; it.todo('saveSlots: a slot with schema 99 stays in place and in storage');; it.todo('saveSlots: an invalid slot is quarantined');; it.todo('saveSlots: a slot beyond the slot limit is quarantined');; it.todo('saveSlots: an unparseable value is quarantined and defaults load');; it.todo('settings: an unparseable value is quarantined and defaults load');; it.todo('timezone: an unparseable value is quarantined and defaults load');; it.todo('currency: an unparseable value is quarantined and defaults load');; it.todo('forecast: an unparseable value is quarantined and defaults load');; it.todo('consent: an unparseable value is quarantined and defaults load');; it.todo('disclosure: an unparseable value is quarantined and defaults load');; it.todo('forecast: an invalid stored value falls back to table');

## Phase 2: Normalizer core A - helpers, issue channel, field list, dates
- **Status:** COMPLETED
- **Objective:** Add the pure foundation modules of D23-D26 with tests. Nothing is wired into existing code.
- **Dependencies:** Phase 1 completed.
- **Exit Deliverable:** `src/lib/isRecord.ts`, `src/lib/dataIssues.ts`, `src/lib/tripDocument/{issues,fields,dates}.ts` used by Phases 3 onward.

### Tasks
- [x] Create `src/lib/isRecord.ts`: `export function isRecord(value: unknown): value is Record<string, unknown>` with body `!!value && typeof value === 'object' && !Array.isArray(value)` (identical to the private function in `src/store/tripRoute.ts`). Test `src/lib/isRecord.test.ts`: 'accepts plain objects', 'rejects arrays null and primitives'.
- [x] Create `src/lib/tripDocument/issues.ts`: `export type IssueAction = 'repaired' | 'dropped' | 'defaulted' | 'quarantined' | 'kept-unreadable' | 'write-failed' | 'blocked'`; `export interface DataIssue { code: string; path: string; action: IssueAction; detail?: string }`; `export interface Normalized<T> { value: T; issues: DataIssue[] }`.
- [x] Create `src/lib/dataIssues.ts` per D25: `reportDataIssues(source: string, issues: readonly DataIssue[]): void`, `getDataIssueLog(): readonly LoggedDataIssue[]` where `LoggedDataIssue = DataIssue & {source: string; at: string}`, `clearDataIssueLog(): void`. Memory key is `source|code|path`. Test `src/lib/dataIssues.test.ts`: 'warns once per source code and path', 'logs each new issue once and caps the log at 200 entries dropping the oldest', 'clearDataIssueLog resets the log and the once-per-session memory'.
- [x] Create `src/lib/tripDocument/fields.ts`: `export const TRIP_CONTENT_FIELDS = ['tripId','tripName','globalMarkup','couples','nonPayingTravellers','costs','stops','extraCurrencies','exchangeRates','region','targetCurrency','tripStartDate','tripEndDate'] as const` (this is the exact order of `partialize` in `src/store/tripStore.ts` lines 720-734); `export type TripContentField`; `export interface TripContent` with all 13 required, typed with `Couple`, `NonPayingTraveller`, `CostEntry`, `Stop`, `ExchangeRate`, `Region` from `@/store/types` (`import type`); `export function pickTripContent(source: TripContent): TripContent` that copies exactly those 13 keys in tuple order using a loop and a single cast.
- [x] Create `src/lib/tripDocument/dates.ts`: `normalizeTripDates(start: unknown, end: unknown): Normalized<{tripStartDate: string; tripEndDate: string}>` with exactly the rule of `tripStore.ts` lines 31-36 (valid date-only via `isValidDateOnly` from `@/lib/dateOnly`; an end date with no start or before the start clears both). Issues: code `trip-dates-invalid`, path `tripStartDate` or `tripEndDate`, action `repaired`, emitted only when the input was not undefined and differs from the output. Also export `dateOrNull(value: unknown): string | null` (a non-empty string stays, anything else becomes null), `dateFromNull(value: string | null | undefined): string` (null or undefined becomes ''), and `isIsoTimestamp(value: unknown): value is string` (matches `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/` and `Number.isFinite(Date.parse(value))`).
- [x] Tests (colocated in `src/lib/tripDocument/`): `fields.test.ts` ('lists the thirteen content fields in persisted order', 'pickTripContent copies exactly the thirteen fields in order', and a compile-time check `expectTypeOf<keyof TripSnapshot>().toEqualTypeOf<TripContentField>()` imported from `vitest`, using `TripSnapshot` from `@/store/types`); `dates.test.ts` ('keeps valid dates', 'clears an end date before the start', 'clears an end date without a start', 'drops invalid calendar dates and reports them', 'dateOrNull and dateFromNull round trip', 'isIsoTimestamp accepts ISO timestamps and rejects date-only and garbage').

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `isRecord` and the issue channel behave as specified | Mandatory | `npx vitest run src/lib/isRecord.test.ts src/lib/dataIssues.test.ts` | PASS: focused isRecord and dataIssues tests. |
| Field list is the 13 fields in persisted order and `TripSnapshot` keys equal them (compile-time) | Mandatory | `npx vitest run src/lib/tripDocument/fields.test.ts` and `npx tsc -b` | PASS: fields tests and npx tsc -b. |
| Date normalizer reproduces the tripStore rule | Mandatory | `npx vitest run src/lib/tripDocument/dates.test.ts` | PASS: dates tests. |
| No existing file modified | Mandatory | `git status --short` shows only new files under `src/lib/` | PASS: only new src/lib files in phase; no existing files changed. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 135 files, 1439 passed, 16 todo; prior run had two unrelated 5s timeouts. |

### Scope & Diff Guardrails
- Only new files under `src/lib/` and `src/lib/tripDocument/`. `src/lib/tripDocument/` must import no zustand store, `toastStore` or `@/i18n` module (allowed: `@/lib/dateOnly`, `@/store/types`, `@/store/tripRoute`, `@/store/tripId`).

### Phase Record
- **Artifacts created/modified:** Nine new files: src/lib/isRecord{,.test}.ts, dataIssues{,.test}.ts, tripDocument/{issues,fields,fields.test,dates,dates.test}.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Pure foundation is ready for structure and field validation.

## Phase 3: Normalizer core B - structure, field validation, entry point
- **Status:** COMPLETED
- **Objective:** Add `structure.ts`, `validateFields.ts` and `index.ts` (D23, D24) with tests. Nothing is wired yet.
- **Dependencies:** Phase 2 completed.
- **Exit Deliverable:** `normalizeTripDocument`, `validateTripFields`, `normalizeTripStructure`, `normalizeExchangeRates`, `hasRequiredTripShape` used by Phases 4, 5, 20.

### Tasks
- [x] Create `src/lib/tripDocument/structure.ts`: `normalizeTripStructure(input: {tripStartDate?: unknown; tripEndDate?: unknown; stops?: unknown; extraCurrencies?: unknown; costs?: unknown}, fallbackCosts: CostEntry[] = []): Normalized<{tripStartDate: string; tripEndDate: string; stops: Stop[]; extraCurrencies: string[]; costs: CostEntry[]}>`. Dates via `normalizeTripDates`; `stops = normalizeStops(input.stops)`; `extraCurrencies = normalizeExtraCurrencies(input.extraCurrencies)` (from `@/store/types`); `costs = Array.isArray(input.costs) ? normalizeCostLinks(input.costs as CostEntry[], stops) : fallbackCosts` (`normalizeStops`, `normalizeCostLinks` from `@/store/tripRoute`). One coarse issue per field when the input field was not undefined and `JSON.stringify(input) !== JSON.stringify(output)`; codes `stops-normalized`, `extra-currencies-normalized`, `cost-links-normalized` (path `costs`), action `repaired`; date issues come from `normalizeTripDates`.
- [x] Create `src/lib/tripDocument/validateFields.ts` per D24 with these exports:
  - `export type ValidatedTripFields = Omit<TripContent, 'stops' | 'extraCurrencies' | 'tripStartDate' | 'tripEndDate'> & { stops?: unknown; extraCurrencies?: unknown; tripStartDate?: unknown; tripEndDate?: unknown; meta?: unknown }`.
  - `validateTripFields(raw: Record<string, unknown>, fallback: TripContent): Normalized<ValidatedTripFields>`: output keys follow the raw key order of recognized keys, then any missing of the nine non-structure fields (tripId, tripName, globalMarkup, couples, nonPayingTravellers, costs, exchangeRates, region, targetCurrency) from the fallback; the four structure fields are copied from raw only when present (never from the fallback); `meta` is copied untouched when present; every other key is dropped. Apply every D24 rule; kept entries are spread-copied and repaired fields reassigned.
  - `normalizeExchangeRates(raw: unknown): Normalized<ExchangeRate[]>` per D24 (non-array input returns `[]` with one `field-invalid` issue at path `exchangeRates`).
  - `hasRequiredTripShape(raw: unknown): boolean`: true only when `raw` is a record with `typeof tripId === 'string'`, `typeof tripName === 'string'`, `typeof targetCurrency === 'string'`, `typeof region === 'string'`, `Array.isArray` true for `couples`, `nonPayingTravellers`, `costs`, `exchangeRates`, and `typeof globalMarkup === 'number'` (these are the checks `normalizePersistedSlot` in `saveSlotStore.ts` applies today).
- [x] Create `src/lib/tripDocument/index.ts` re-exporting the modules and defining `normalizeTripDocument(raw: unknown, fallback: TripContent): Normalized<TripContent & {meta?: unknown}>`: a non-record `raw` returns `pickTripContent(fallback)` with one issue `{code: 'document-invalid', path: '', action: 'defaulted'}`; otherwise `validateTripFields`, then `normalizeTripStructure` over its structure fields with `fallback.costs`, merge both results (structure results replace the raw structure fields) and concatenate issues; `meta` is passed through only if present.
- [x] Tests in `src/lib/tripDocument/`: `structure.test.ts` ('passes normalized structure through with no issues', 'drops dangling cost links and reports one coarse issue', 'missing structure fields become empty'); `validateFields.test.ts` (one test per D24 rule group: 'repairs couples', 'repairs non-paying travellers', 'repairs costs', 'drops malformed exchange rates and keeps first valid duplicate', 'coerces isOverridden only when present and not boolean', 'repairs scalars', 'wrong-typed container falls back with a field-invalid issue', 'unknown keys are dropped but meta is kept', 'does not truncate 101 couples or 1001 costs', 'hasRequiredTripShape accepts V160_TRIP and rejects missing arrays'); `index.test.ts` ('V160_TRIP (imported from src/store/persistedFixtures.ts) passes with zero issues and deep-equal content', 'is idempotent: normalizing twice equals normalizing once', 'a non-record input returns the fallback plus one issue', 'a missing stops field becomes empty and never comes from the fallback').

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Valid v1.6.0 trip normalizes with zero issues and identical content | Mandatory | `npx vitest run src/lib/tripDocument/index.test.ts` | PASS: index tests, 4 passed. |
| Every D24 rule group has a passing test; no truncation at 101 couples / 1001 costs | Mandatory | `npx vitest run src/lib/tripDocument/validateFields.test.ts` | PASS: validateFields tests, 10 passed. |
| Structure normalization matches the existing `tripRoute` functions | Mandatory | `npx vitest run src/lib/tripDocument/structure.test.ts` | PASS: structure tests, 3 passed. |
| No existing file modified | Mandatory | `git status --short` shows only new files under `src/lib/tripDocument/` | PASS: only six new tripDocument phase files; prior phases retained. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 138 files, 1456 passed, 16 todo; prior run had one blog timeout. |

### Scope & Diff Guardrails
- Only new files under `src/lib/tripDocument/`. No store module is imported by them.

### Phase Record
- **Artifacts created/modified:** New src/lib/tripDocument/{structure,validateFields,index}.ts and corresponding tests.
- **Decisions/deviations:** None yet
- **Next-phase context:** Normalizer exports ready for trip-store integration.

## Phase 4: Wire the core into the trip store
- **Status:** COMPLETED
- **Objective:** `tripStore.ts` uses the shared field list and normalizer for `merge` and `loadSnapshot`; `HistorySnapshot`, `snapshotOf`, `getSnapshot`, `partialize` derive from `TRIP_CONTENT_FIELDS`; `same()` becomes a compile-time exhaustive per-field table. No behavior change for valid data.
- **Dependencies:** Phases 1 and 3 completed.

### Tasks
- [x] In `src/store/tripStore.ts` delete the private `normalizeTripDates` (lines 31-36) and the now-unused `isValidDateOnly` import only if nothing else in the file uses it (`setTripDates` still uses it, so keep the import). Import `normalizeTripDocument`, `pickTripContent`, `TRIP_CONTENT_FIELDS`, `type TripContentField` from `@/lib/tripDocument`, `isRecord` from `@/lib/isRecord`, `reportDataIssues` from `@/lib/dataIssues`.
- [x] Change `type HistorySnapshot` to `Pick<TripStore, TripContentField>`. Rewrite `snapshotOf(state)` as `return pickTripContent(state)`; rewrite `getSnapshot` to `return pickTripContent(get())`; rewrite `partialize` to `(state) => pickTripContent(state)`.
- [x] Rewrite `same()` as a hand-written per-field table (do NOT loop with one comparison): `const FIELD_EQUALS: { [K in TripContentField]: (a: HistorySnapshot[K], b: HistorySnapshot[K]) => boolean }` with `tripId`, `tripName`, `globalMarkup`, `region`, `targetCurrency`, `tripStartDate`, `tripEndDate` using `a === b`; `couples`, `nonPayingTravellers`, `costs`, `stops`, `extraCurrencies` using `sameArray`; `exchangeRates` using `(a, b) => a === b || sameOverrides(a, b)`. Then `function same(a, b) { return TRIP_CONTENT_FIELDS.every((field) => (FIELD_EQUALS[field] as (x: unknown, y: unknown) => boolean)(a[field], b[field])); }`. Keep `sameArray`, `sameOverrides`, `restoreRates` unchanged (`sameOverrides` already compares only currency and rateToUSD of overridden entries, so it needs no change).
- [x] Replace the `merge` option body: if `persistedState` is `undefined` or `null` return `currentState`; if it is any other non-record return `currentState` after `reportDataIssues('trip-store', [{code: 'state-invalid', path: '', action: 'defaulted'}])`; otherwise copy it, set `hadLegacyTheme = 'theme' in copy`, delete `copy.theme`, call `normalizeTripDocument(copy, pickTripContent(currentState))`, `reportDataIssues('trip-store', issues)` and return `{...currentState, ...pickTripContent(value as TripContent), ...(hadLegacyTheme ? {isDirty: false} : {})} as TripStore` (only the 13 content fields are applied; `meta` is not added until Phase 12).
- [x] Rewrite `loadSnapshot`: keep the date-draft toast line unchanged; replace the hand-built sanitization with `const { value, issues } = normalizeTripDocument(snapshot, pickTripContent(get()))`, `reportDataIssues('load-snapshot', issues)`, `const content = pickTripContent(value as TripContent)`; `set({ ...content, dateDraftError: '', tripIdentityRevision: get().tripIdentityRevision + 1, isDirty: false })` (so unknown snapshot keys no longer leak into state); keep `past = []; future = []`, the `suppressHistory` handling, `baseline = snapshotOf(content)`, `historyReady = true` and the final `set({ canUndo: false, canRedo: false })` exactly as today.
- [x] Tests: add to `src/store/tripStore.test.ts` 'loadSnapshot ignores unknown snapshot keys' and 'loadSnapshot repairs a snapshot with malformed couples'. Replace the Phase 1 todos with real tests in `src/store/persistedData.characterization.test.ts` using the `CORRUPT_TRIP_*` fixtures: 'trip: couples stored as a string load without throwing' (rehydrate resolves, `couples` is `[]`, `tripName` preserved, `getDataIssueLog()` has an entry with source 'trip-store', code 'field-invalid', path 'couples'); 'trip: malformed exchange rate entries are dropped individually' (only EUR remains, log has `entry-dropped` entries); 'trip: malformed costs keep their repairable entries' (one cost, id 'c1', value 12, assignedCoupleIds `[]`). Call `clearDataIssueLog()` in `beforeEach` of those tests. Fix any existing test the stricter loading breaks per rule E2.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Characterization tests from Phase 1 unchanged and green (v1.6.0 behavior preserved) | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts` | PASS: characterization 18 passed, 12 todo. |
| Corrupt trip fixtures load without throwing and produce issue-log entries | Mandatory | The three enabled tests named in the tasks pass | PASS: three corrupt fixture tests enabled and passing, with expected issue logs. |
| Field list is derived once; `same()` is compile-time exhaustive | Mandatory | `npx tsc -b`; `grep -n "TRIP_CONTENT_FIELDS" src/store/tripStore.ts` shows `snapshotOf`/`same` use it; `grep -n "tripStartDate: state.tripStartDate" src/store/tripStore.ts` returns nothing | PASS: npx tsc -b and diff review of shared list and comparisons. |
| Existing history, undo and trip tests still pass without weakened assertions | Mandatory | `npx vitest run src/store` | PASS: npx vitest run src/store, 17 files, 268 passed, 13 todo. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 138 files, 1461 passed, 13 todo. |

### Scope & Diff Guardrails
- Edit only `src/store/tripStore.ts` and test files. Do not touch `saveSlotStore.ts`, `types.ts`, xlsx files, `settingsStore.ts`.
- `same()` comparison semantics per field must remain exactly as before.

### Phase Record
- **Artifacts created/modified:** src/store/tripStore.ts, tripStore.test.ts, persistedData.characterization.test.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Trip store now uses normalizer; save-slot and XLSX boundaries remain for Phase 5.

## Phase 5: Wire the core into save slots and XLSX import validation
- **Status:** COMPLETED
- **Objective:** `sanitizeSnapshot`, `normalizePersistedSlot` and `src/lib/xlsx/validate.ts` use the shared core while keeping stored key order and drop behavior byte-identical.
- **Dependencies:** Phases 1 and 3 completed.

### Tasks
- [x] In `src/store/saveSlotStore.ts` `sanitizeSnapshot`: replace the inline date logic (the local `valid` function and the three lines assigning `tripStartDate` / `tripEndDate`) with `const { value: dates } = normalizeTripDates(sanitized.tripStartDate, sanitized.tripEndDate); sanitized.tripStartDate = dates.tripStartDate; sanitized.tripEndDate = dates.tripEndDate;` (assign start before end, as today). Keep every other line (the `theme` delete, `stops` / `extraCurrencies` delete-and-re-add) unchanged so key order is identical. Remove the `isValidDateOnly` import only if it becomes unused.
- [x] In `normalizePersistedSlot`: after `const snapshot = sanitizeSnapshot(data as TripSnapshot)`, replace the inline `hasRequiredSnapshot` block with `if (!hasRequiredTripShape(snapshot)) return null`. Then call `validateTripFields(snapshot as unknown as Record<string, unknown>, SLOT_FIELD_FALLBACK)` where `SLOT_FIELD_FALLBACK` is a module constant `{tripId: '', tripName: '', globalMarkup: 0, couples: [], nonPayingTravellers: [], costs: [], stops: [], extraCurrencies: [], exchangeRates: [], region: 'Europe', targetCurrency: 'USD', tripStartDate: '', tripEndDate: ''}`; use the returned `value` (cast to `TripSnapshot`) as the slot `data` and as the source of `tripId`, `tripName`, `couples.length`, `costs.length`, `targetCurrency` fallbacks; call `reportDataIssues('save-slots', issues)`. A slot that fails `hasRequiredTripShape` is still dropped (unchanged).
- [x] In `src/lib/xlsx/validate.ts`: (1) dates: keep `validateDate` and the 'Invalid trip dates were omitted.' warning, then compute `const dates = normalizeTripDates(tripStartDate, tripEndDate).value`; if `tripEndDate` is non-empty and `dates.tripEndDate === ''` push the existing warning 'Trip end date must be on or after the start date; trip dates were omitted.'; use `dates` for both values. (2) `validateExchangeRates`: keep its uppercase-and-first-seen loop, build candidates `{currency, rateToUSD: Number(r.rateToUSD), isOverridden: r.isOverridden === true}` and return `normalizeExchangeRates(candidates).value`. (3) Before returning, run `normalizeTripStructure({tripStartDate, tripEndDate, stops, extraCurrencies, costs})`, use its `value` for those five fields and send its `issues` to `reportDataIssues('xlsx-import', issues)` (never to `warnings`).
- [x] Tests: in `src/store/saveSlotStore.test.ts` add 'normalizePersistedSaveSlotState repairs a slot with a wrong-typed costs entry and logs it'. In `src/lib/xlsx/__tests__/importWorkbook.test.ts` add 'import still returns identical warnings for a valid workbook' (assert `warnings` equals `[]` for `makeExportable()` round trip). Keep Phase 1 'slot data JSON is pinned' green (it must pass unchanged; do not edit its literal).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `sanitizeSnapshot` output and key order unchanged | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts -t "slot data JSON is pinned"` | PASS: pinned slot JSON test unchanged. |
| Slot hydration validates fields and reports issues; drop behavior unchanged | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts` | PASS: saveSlotStore tests, 28 passed. |
| XLSX import warnings contract unchanged | Mandatory | `npx vitest run src/lib/xlsx` | PASS: XLSX tests, 54 passed. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 138 files, 1463 passed, 13 todo. |

### Scope & Diff Guardrails
- Edit only `src/store/saveSlotStore.ts`, `src/lib/xlsx/validate.ts` and test files. Do not touch `tripStore.ts` or `types.ts`.

### Phase Record
- **Artifacts created/modified:** src/store/saveSlotStore.ts and test; src/lib/xlsx/validate.ts and importWorkbook.test.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Shared normalization integrated; persistence factory begins in Phase 6.

## Phase 6: Persistence factory A - keys, raw storage, backup, quarantine, hydration gate, scope registry
- **Status:** COMPLETED
- **Objective:** Add the simple, independently testable modules of `src/store/persist/` (D17, D20-D22, D31). No store is converted.
- **Dependencies:** Phase 2 completed.
- **Exit Deliverable:** `src/store/persist/{types,keys,rawStorage,backup,quarantine,hydration,scopes}.ts` for Phase 7.

### Tasks
- [x] Create `src/store/persist/keys.ts` per D17: `StoreId`, `STORAGE_KEYS` (the 8 literals from the scope table), `storageKey(id)`, `backupKey(key)` returning `travel-toolkit-backup-v1.6:${key}`, `quarantineKey(key)` returning `travel-toolkit-quarantine:${key}`, `getStorageNamespace(): string | null` returning null; `storageKey` prefixes `${ns}:` only when the namespace is non-null.
- [x] Create `src/store/persist/rawStorage.ts`: `export type RawRead = { ok: true; value: string | null } | { ok: false }`; `rawGet(key): RawRead` (try/catch around `window.localStorage.getItem`, `console.error(\`Unable to read ${key} from local storage.\`, error)` on failure); `rawSet(key, value): boolean` and `rawRemove(key): boolean` with the same try/catch and `console.error` messages as `src/store/safeStorage.ts` ('Unable to write ... to local storage.' / 'Unable to remove ... from local storage.'). Do NOT edit `safeStorage.ts`.
- [x] Create `src/store/persist/backup.ts`: `backupOnce(key: string, raw: string, now: string = new Date().toISOString()): boolean` writes `{"backedUpAt": now, "raw": raw}` at `backupKey(key)` only when that key has no value; returns true when a backup already exists or was written, false when the read or write failed; never overwrites.
- [x] Create `src/store/persist/quarantine.ts`: `quarantine(key: string, reason: string, raw: unknown, now: string = new Date().toISOString()): boolean` per D21: reads `quarantineKey(key)`; if a value exists but does not parse to `{entries: array}` return false without writing; skip the append (return true) when an entry with equal `JSON.stringify(raw)` exists; otherwise append `{at: now, reason, raw}` and return the `rawSet` result.
- [x] Create `src/store/persist/types.ts`: `SyncScope = 'sync' | 'device-local'`, `StoreScope = SyncScope | Record<string, SyncScope>`, `MigrationContext`, `MigrationResult`, `PersistedStoreConfig<S, P extends object>` exactly as D16 (import `StoreId` from `./keys`, `Normalized` from `@/lib/tripDocument/issues`).
- [x] Create `src/store/persist/hydration.ts` per D22: `HydratableStore = { persist: { hasHydrated(): boolean; onFinishHydration(listener: (state: never) => void): () => void } }`; `registerHydration(store)`, `areStoresHydrated()`, `whenStoresHydrated(): Promise<void>` (resolves immediately when all registered stores report hydrated, otherwise resolves after every pending store fires `onFinishHydration`), and `resetHydrationRegistry()` (tests only).
- [x] Create `src/store/persist/scopes.ts`: `registerStoreScope(id: StoreId, scope: StoreScope): void`, `getStoreScopes(): Partial<Record<StoreId, StoreScope>>` (returns a copy), `pickByScope(id: StoreId, state: Record<string, unknown>, scope: SyncScope): Record<string, unknown>` (whole-store scope returns a shallow copy when equal else `{}`; per-field scope returns only the fields mapped to `scope`).
- [x] Tests in `src/store/persist/`: `keys.test.ts` ('STORAGE_KEYS holds the eight literal keys exactly', 'backupKey and quarantineKey prefixes', 'getStorageNamespace returns null'); `rawStorage.test.ts` ('rawGet distinguishes absent from read failure', 'rawSet and rawRemove return false when storage throws'); `backup.test.ts` ('writes once and never overwrites', 'returns false when the write fails'); `quarantine.test.ts` ('appends entries and dedupes by raw value', 'does not overwrite an unreadable existing record and returns false', 'returns false when the write fails'); `hydration.test.ts` ('resolves immediately when all stores are hydrated', 'waits for onFinishHydration of pending stores'); `scopes.test.ts` ('pickByScope picks whole-store and per-field scopes'). Mock failures with `vi.spyOn(Storage.prototype, 'setItem' | 'getItem')`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Keys, backup and quarantine key formats exact | Mandatory | `npx vitest run src/store/persist/keys.test.ts src/store/persist/backup.test.ts src/store/persist/quarantine.test.ts` | PASS: keys, backup and quarantine tests. |
| Raw storage helpers never throw and report read failure separately | Mandatory | `npx vitest run src/store/persist/rawStorage.test.ts` | PASS: rawStorage tests including mocked failures. |
| Hydration gate and scope registry behave as specified | Mandatory | `npx vitest run src/store/persist/hydration.test.ts src/store/persist/scopes.test.ts` | PASS: hydration and scopes tests. |
| No existing file modified | Mandatory | `git status --short` shows only new files under `src/store/persist/` | PASS: phase creates files only in src/store/persist. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 144 files, 1477 passed, 13 todo. |

### Scope & Diff Guardrails
- Only new files under `src/store/persist/`. The persist modules must not import any store module (`useTripStore` and friends).

### Phase Record
- **Artifacts created/modified:** src/store/persist/{types,keys,rawStorage,backup,quarantine,hydration,scopes}.ts and six tests.
- **Decisions/deviations:** None yet
- **Next-phase context:** Storage primitives and registry ready for versioned storage and factory.

## Phase 7: Persistence factory B - versioned storage and createPersistedStore
- **Status:** COMPLETED
- **Objective:** Implement D16, D18, D19 as `versionedStorage.ts` and `createPersistedStore.ts` with full isolated tests. No store is converted.
- **Dependencies:** Phase 6 completed.
- **Exit Deliverable:** `createPersistedStore`, `resetVersionedStorageSession`, `readRecord`, `pickField` exported from `src/store/persist/index.ts` for Phases 8-10, 12, 15.

### Tasks
- [x] Create `src/store/persist/versionedStorage.ts` exporting `createVersionedStorage<P>(config: PersistedStoreConfig<unknown, P>): PersistStorage<P>` (type `PersistStorage` from `zustand/middleware`). Implement D18 and D19 exactly, with these module-level session structures shared by all instances: `effectiveState: Map<string, Record<string, unknown>>`, `blockedKeys: Set<string>`. Issue source name is `storage:${config.id}` and issues use these codes: `envelope-unparseable` (quarantined), `envelope-newer` (quarantined), `migrated` (repaired), `backup-failed` (write-failed), `quarantine-failed` (write-failed), `write-failed` (write-failed), `writes-blocked` (blocked), `race-retry-exhausted` (write-failed). Envelope rules: parsed value must be a record whose `state` is a record, else treat as unparseable; envelope version is `parsed.version` when a number, else 0. Unparseable data also calls `console.error` once. `getItem` follows D18 steps 1-6; for an envelope version lower than `config.version` with no `migrate` function pass the state through. After `migrate` returns `ok`, quarantine every listed item; if the backup write or any quarantine write failed, do not rewrite the live key (block writes for the session only when a quarantine write failed) and return the migrated state in memory. Compare-and-swap: re-read raw with `rawGet`; if it differs from the raw read in step 1, repeat from the top at most 2 times, then return the migrated state in memory without writing. `setItem(name, value)`: blocked key means no-op plus one `writes-blocked` issue; otherwise serialize `JSON.stringify(value)`, skip when `rawGet(name)` returns `ok` with an equal string, else `rawSet` (report `write-failed` on false) and update `effectiveState`. `removeItem(name)`: delete the cache entry and the block, then `rawRemove`. Also export `readPeerState(id: StoreId): Record<string, unknown> | null` (cache first, else parse raw and return `.state` if it is a record, else null) and `resetVersionedStorageSession(): void` (clears both structures; tests only). Build the `MigrationContext` as `{peer: readPeerState, now: () => new Date().toISOString(), newUuid: () => crypto.randomUUID()}`.
- [x] Create `src/store/persist/validation.ts` with two helpers used by later store conversions: `readRecord(persisted: unknown): Normalized<Record<string, unknown>>` (record returns itself; undefined or null returns `{}` with no issue; any other value returns `{}` with one issue `{code: 'state-invalid', path: '', action: 'defaulted'}`) and `pickField<T>(record: Record<string, unknown>, key: string, guard: (v: unknown) => v is T, fallback: T, issues: DataIssue[]): T` (absent key returns the fallback silently; present but invalid returns the fallback and pushes `{code: 'field-invalid', path: key, action: 'defaulted'}`).
- [x] Create `src/store/persist/createPersistedStore.ts` per D16: options passed to `persist` are `{name: storageKey(config.id), version: config.version, partialize: config.partialize, storage: createVersionedStorage(config), merge, onRehydrateStorage}` where `merge = (persisted, current) => { const { value, issues } = config.validate(persisted, current as S); reportDataIssues(\`store:${config.id}\`, issues); return value; }` and `onRehydrateStorage = () => { config.onBeforeHydrate?.(); return (state, error) => { if (error) console.error(\`Unable to hydrate ${config.id}.\`, error); else if (state) config.onHydrated?.(state); config.onHydrateSettled?.(); }; }`. After creating the hook: `registerHydration(store)` and `registerStoreScope(config.id, config.scope)`; return the hook. The creator parameter type is `StateCreator<S, [['zustand/persist', unknown]]>`; the return type is `UseBoundStore<Mutate<StoreApi<S>, [['zustand/persist', P]]>>`. If `tsc` rejects the generics, adjust only the generic arguments; do not use `any` and do not change runtime behavior.
- [x] Create `src/store/persist/index.ts` exporting `createPersistedStore`, `whenStoresHydrated`, `areStoresHydrated`, `registerHydration`, `storageKey`, `STORAGE_KEYS`, `readPeerState`, `readRecord`, `pickField`, `resetVersionedStorageSession`, `getStoreScopes`, `pickByScope`, and the types.
- [x] Edit `vitest.setup.ts` (repo root): import `resetVersionedStorageSession` from `@/store/persist/versionedStorage` and call it at the start of the existing `afterEach` callback. Change nothing else in that file.
- [x] Tests (all with a throwaway store whose id is `'forecast'` and key `travel-toolkit-forecast-data`, shape `{count: number, label: string}`; do not import the real `forecastStore`): `versionedStorage.test.ts` with these tests: 'returns valid current data without writing'; 'migrates once: backup written once, migrated value written once, second read writes nothing'; 'restarts the migration when the raw value changes before the write' (a `migrate` mock that on its first call overwrites the raw key with another value that also needs migration; assert `migrate` called twice and the final stored value equals the second migration); 'quarantines a newer envelope, blocks writes and leaves the raw value untouched'; 'quarantines an unparseable value, logs console.error and returns null'; 'does not throw when the write-back fails and keeps the old raw value' (mock `Storage.prototype.setItem` to throw on the live key); 'does not rewrite the live key when the backup write fails'; 'blocks writes for the session when a quarantine write fails'; 'skips setItem when the serialized value is identical'; 'clearStorage removes the key and lifts the block'; 'migrateMissing result is written when non-null'; 'readPeerState reads the session cache first then the raw value'. `createPersistedStore.test.ts`: 'returns the real zustand hook with persist helpers'; 'merge reports validate issues with source store:forecast'; 'onBeforeHydrate onHydrated and onHydrateSettled run in order on rehydrate'; 'onHydrateSettled runs after a hydration error'; 'registers hydration and scope'; 'whenStoresHydrated resolves'. `validation.test.ts`: 'readRecord handles record undefined and invalid input'; 'pickField falls back and reports only present invalid values'.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Migration writes a backup once and the migrated value once; a second read writes nothing | Mandatory | `npx vitest run src/store/persist/versionedStorage.test.ts -t "migrates once"` | PASS: migrate-once test including lower envelope with false predicate, and identity migration regression. |
| Compare-and-swap restart, newer envelope, unparseable value, backup/quarantine/write failures behave per D18/D19 | Mandatory | `npx vitest run src/store/persist/versionedStorage.test.ts` | PASS: versionedStorage suite, 14 tests, including failed unsupported quarantine. |
| Factory returns the real zustand hook and wires hooks, hydration and scope | Mandatory | `npx vitest run src/store/persist/createPersistedStore.test.ts` | PASS: createPersistedStore suite, 6 tests. |
| Validation helpers behave as specified | Mandatory | `npx vitest run src/store/persist/validation.test.ts` | PASS: validation suite, 2 tests. |
| Existing stores and tests unaffected | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=2 npx vitest run, 147 files, 1499 passed, 13 todo; prior one-worker runs had intermittent unrelated UI timeouts. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |

### Scope & Diff Guardrails
- Diff = new files under `src/store/persist/` plus the one edit to `vitest.setup.ts`. No store file changes. `safeStorage.ts` untouched.

### Phase Record
- **Artifacts created/modified:** src/store/persist/{versionedStorage,validation,createPersistedStore,index}.ts and three tests; vitest.setup.ts.
- **Decisions/deviations:** Review caught lower-envelope migration predicate and identity migration edge cases and unsupported quarantine failure reporting; corrected with tests.
- **Next-phase context:** Factory, storage and validation helpers ready for store conversions.

## Phase 8: Device-local stores (currency, forecast, consent, disclosure) and the hydration gate
- **Status:** COMPLETED
- **Objective:** Convert the four device-local stores to `createPersistedStore` with validation; `main.tsx` waits for `whenStoresHydrated()`.
- **Dependencies:** Phase 7 completed.

### Tasks
- [x] Overlap check (section 2): run `git status --short -- src/i18n.ts src/main.tsx src/routes/__root.tsx src/store/settingsStore.ts`. STOP if any file shows changes (no earlier phase touches these four files).
- [x] `src/store/currencyStore.ts`: replace `create(persist(...))` with `createPersistedStore<CurrencyStore, {region: Region; amount: string; baseCurrency: string; targetCurrency: string}>({ id: 'currency', version: 0, scope: 'device-local', partialize: (s) => ({ region: s.region, amount: s.amount, baseCurrency: s.baseCurrency, targetCurrency: s.targetCurrency }), validate }, (set) => ({ ...existing creator body unchanged }))`. `validate(persisted, current)`: `readRecord`, then `pickField` for `region` (guard: value is in `REGION_LIST`), `amount` (typeof string), `baseCurrency` and `targetCurrency` (string matching `/^[A-Z]{3}$/`); fallback is the current value; return `{value: {...current, ...picked}, issues}`.
- [x] `src/store/forecastStore.ts`: same pattern, id 'forecast', version 0, partialize `{dailyBreakdownView}`, validate: value must be 'table' or 'single-day' else the current value.
- [x] `src/store/consentStore.ts`: id 'consent', version 0, partialize `{consentChoice, analyticsConsent}`, validate: `consentChoice` in 'unset' / 'accepted' / 'rejected', `analyticsConsent` boolean, else current.
- [x] `src/store/disclosureStore.ts`: id 'disclosure', version 1, partialize `{open}`, validate = the existing `merge` allowlist logic moved unchanged (only the ids in `DISCLOSURE_IDS` with boolean values survive). Remove the local `isRecord` (import `isRecord` from `@/lib/isRecord`), the `safeStorage` import, `createJSONStorage` / `persist` imports and the `DISCLOSURE_STORAGE_KEY` constant.
- [x] In all four files remove the key literal; the key now comes from `storageKey(id)` inside the factory.
- [x] `src/main.tsx`: import `whenStoresHydrated` from `@/store/persist`; wrap the existing `languageReady` / `languageTimeout` / `Promise.race(...).finally(render)` block (lines 21-30) in `void whenStoresHydrated().then(() => { ... })` leaving the block's code unchanged inside. Make no other edit.
- [x] Tests: update the existing `currencyStore.test.ts`, `consentStore.test.ts`, `disclosureStore.test.ts` only per rule E2. Add per store an invalid-value test ('currency: an invalid stored region falls back to the current value', 'consent: an invalid stored choice falls back', 'disclosure: non-boolean entries are dropped' if not already covered, 'forecast: an invalid stored value falls back to table'). In `forecastStore.test.ts` replace the Phase 1 todo with the real test. In `src/store/persistedData.characterization.test.ts` replace the four `currency/forecast/consent/disclosure ... unparseable value is quarantined and defaults load` todos with real tests: seed `'{broken'` on the key, `await store.persist.rehydrate()`, assert the store state equals its defaults, `readPersisted`-style raw read of `travel-toolkit-quarantine:<key>` contains an entry whose `raw` is `'{broken'`, and the live raw value is still `'{broken'`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Same keys and envelopes; existing literal-key tests green | Mandatory | `npx vitest run src/store/currencyStore.test.ts src/store/consentStore.test.ts src/store/disclosureStore.test.ts src/store/forecastStore.test.ts` | PASS: four store suites and characterization, 53 passed. |
| Corrupt values no longer crash and are quarantined, defaults load | Mandatory | The five tests enabled in this phase pass in `persistedData.characterization.test.ts` and `forecastStore.test.ts` | PASS: four quarantine tests and invalid forecast test. |
| Local `isRecord` and `safeStorage` use removed from `disclosureStore.ts` | Mandatory | `grep -n "safeStorage\|function isRecord" src/store/disclosureStore.ts` returns nothing | PASS: rg returned no matches. |
| Startup waits for the hydration gate | Mandatory | `grep -n "whenStoresHydrated" src/main.tsx` shows the wrapper; `npm run build` passes | PASS: whenStoresHydrated wraps language activation and render; build passed. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=2 npx vitest run, 147 files, 1506 passed, 8 todo. Earlier attempts had unrelated intermittent blog timeouts. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build; existing chunk-size warning. |

### Scope & Diff Guardrails
- `src/main.tsx` change is limited to the `whenStoresHydrated` wrapper (overlap guardrail). Do not edit `src/i18n.ts`, `settingsStore.ts`, `__root.tsx`, `index.html`.
- Persisted fields per store must equal today's persisted fields.

### Phase Record
- **Artifacts created/modified:** currencyStore, forecastStore, consentStore, disclosureStore and tests; persistedData.characterization.test.ts; src/main.tsx.
- **Decisions/deviations:** Review caught language activation outside hydration wrapper; corrected and revalidated.
- **Next-phase context:** Four device-local stores use factory; settings conversion is next.

## Phase 9: Settings store - explicit-set, legacy theme fold, startup language
- **Status:** COMPLETED
- **Objective:** Move `settingsStore.ts` to the factory with persisted `explicit`, remove direct `localStorage` use and the load-time theme write-back, and make startup language activation non-marking (D28, D29).
- **Dependencies:** Phase 8 completed.

### Tasks
- [x] Overlap check: run `git status --short -- src/i18n.ts src/main.tsx src/routes/__root.tsx src/store/settingsStore.ts`. The only permitted modified file is `src/main.tsx` (made by Phase 8; confirm Phase 8's Phase Record lists it). Any other modification: STOP.
- [x] `src/store/settingsStore.ts`: delete `SETTINGS_STORAGE_KEY`, `TRIP_STORAGE_KEY`, the local `isRecord`, `readStoredState`, `readStoredThemePreference`, `readLegacyTripTheme`, `initialThemePreference`, `migrateLegacyThemePreferenceBeforeTripCleanup`, the `createJSONStorage` / `persist` / `safeStorage` imports. Import `createPersistedStore` from `@/store/persist` and `isRecord` from `@/lib/isRecord`.
- [x] Add `export const SETTINGS_FIELDS = ['themePreference','exportSchema','exportFilenamePreset','exportIncludeDate','importExchangeRateMode','measurementSystem','clockFormat','preferredCurrency','preferredRegion','language'] as const` and `export type SettingsField`. State gains `explicit: Partial<Record<SettingsField, true>>` (default `{}`). Every one of the 10 existing setters becomes `set((s) => ({ <field>: value, explicit: { ...s.explicit, <field>: true } }))`. Add `applyResolvedLanguage: (language: AppLanguage) => void` that sets `language` only when different and does not touch `explicit`. Set the static default `themePreference: 'light'`.
- [x] Add and export `adoptLegacyTheme(theme: 'light' | 'dark'): void`: `const state = useSettingsStore.getState(); if (state.explicit.themePreference) return; state.setThemePreference(theme);`.
- [x] Factory config: id 'settings', version 0, scope 'sync', partialize = the 10 fields plus `explicit`. `validate` = the existing per-field guards moved unchanged (themePreference invalid becomes 'light'; language `isAppLanguage(v) ? v : v === undefined ? browserLanguage() : 'en'`), plus `explicit` sanitized to a record keeping only keys in `SETTINGS_FIELDS` whose value is `true`; push a `field-invalid` issue for each present-but-invalid field. `needsMigration(state)`: `!isRecord(state.explicit) || !isThemePreference(state.themePreference)`. `migrate(state, _v, ctx)`: copy the state; if `themePreference` is not valid take `ctx.peer('trip')?.theme` when it is 'light' or 'dark' and remember it as legacy-adopted; if `explicit` is not a record build it: a field is `true` when its stored value passes its guard and differs from the static default (`SETTINGS_DEFAULTS` constant: themePreference 'light', exportSchema 'three-sheet', exportFilenamePreset 'tripId', exportIncludeDate true, importExchangeRateMode 'hybrid', measurementSystem 'metric', clockFormat '12h', preferredCurrency 'USD', preferredRegion null; language compared with `browserLanguage()`), and `themePreference` is `true` when legacy-adopted; return `{kind: 'ok', state: next, issues: []}`. `migrateMissing(ctx)`: when `ctx.peer('trip')?.theme` is 'light' or 'dark' return `{themePreference: theme, explicit: {themePreference: true}}`, else null. Remove the `onRehydrateStorage` theme write.
- [x] `src/store/tripStore.ts`: delete the `migrateLegacyThemePreferenceBeforeTripCleanup` entry from the import on line 18 (keep `useSettingsStore`), and delete the comment and call on lines 38-39. Make no other change in that file.
- [x] `src/i18n.ts`: change the signature to `activateLanguage(language, source: 'user' | 'startup' = 'user', loadLocale = ...)`? NO: keep the existing second parameter `loadLocale` in place and add the new optional parameter THIRD: `activateLanguage(language: AppLanguage, loadLocale = <existing default>, source: 'user' | 'startup' = 'user')`. Replace the two writes `useSettingsStore.getState().setLanguage('en')` (line 114) and `useSettingsStore.getState().setLanguage(language)` (line 124) with `source === 'user' ? useSettingsStore.getState().setLanguage(x) : useSettingsStore.getState().applyResolvedLanguage(x)`. Because `loadLocale` precedes it, callers pass `undefined` for the second argument: see the next two tasks. Do not change any other behavior.
- [x] `src/main.tsx` (inside the Phase 8 wrapper) change the call to `activateLanguage(useSettingsStore.getState().language, undefined, 'startup')`. `src/routes/__root.tsx` line 158 change `void activateLanguage(language);` to `void activateLanguage(language, undefined, 'startup');` (the store already holds the value there; a user choice goes through `SettingsMenu`, which stays on the default 'user'). Make no other edit in either file.
- [x] Tests: `src/store/settingsStore.test.ts` add 'loading defaults writes nothing to the settings key', 'startup language activation does not mark language explicit', 'a setter marks its field explicit', 'v160 settings fixture migrates once with a backup key and a second rehydrate does not write', 'legacy trip theme is adopted when the settings key is absent', 'legacy trip theme is adopted when settings exist without a theme', 'explicit marks only values that differ from the default'. Update existing tests per rule E2. In `src/store/theme.test.tsx` make exactly two edits: (1) in 'defaults to Light and persists only the selected preference with existing settings' add `explicit: { themePreference: true }` to the expected persisted state object; (2) in 'uses and stores Light when no site preference or valid legacy theme exists' keep the `themePreference` 'light' assertion and replace the line asserting the stored settings value with `expect(localStorage.getItem(SETTINGS_KEY)).toBeNull()` (deliberate D28 change: defaults are no longer written on load). Do not change any other assertion in that file. Replace the Phase 1 todo 'settings: an unparseable value is quarantined and defaults load' with a real test (raw '{broken', defaults load, quarantine entry exists, live raw unchanged). Add a test in `src/i18n.test.ts` that `activateLanguage('fr-CA', undefined, 'startup')` does not set `explicit.language` and the default call does.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| No direct `window.localStorage` in `settingsStore.ts`; defaults never written back as explicit | Mandatory | `grep -n "localStorage" src/store/settingsStore.ts` returns nothing; tests 'loading defaults writes nothing to the settings key' and 'startup language activation does not mark language explicit' pass | PASS: no localStorage references; defaults/startup tests pass. |
| Persisted settings keep all 10 values plus `explicit`; v160 fixture migrates once with a backup | Mandatory | `npx vitest run src/store/settingsStore.test.ts` | PASS: settings suite 14 tests, including migration and backup. |
| Legacy theme adopted in both hydration orders without direct storage reads | Mandatory | The two legacy-theme tests in `settingsStore.test.ts` pass | PASS: both legacy-theme tests in settings suite. |
| Index.html theme bootstrap test unaffected except the two named edits | Mandatory | `npx vitest run src/store/theme.test.tsx` and `git diff -- src/store/theme.test.tsx` shows only the two named edits | PASS: theme suite 16 tests; diff contains exactly two requested edits. |
| `activateLanguage` stays backward compatible | Mandatory | `npx vitest run src/i18n.test.ts` | PASS: i18n suite 11 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 147 files, 1514 passed, 7 todo; previous two-worker runs had intermittent UI timeouts. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build; existing chunk-size warning. |

### Scope & Diff Guardrails
- Overlap guardrail: in `src/i18n.ts`, `src/main.tsx`, `src/routes/__root.tsx` change only the lines named above; `index.html`, locale catalogs and `docs/plans/site-internationalization/` untouched; no new strings.
- `tripStore.ts` change is limited to the import entry and the two lines named.

### Phase Record
- **Artifacts created/modified:** settingsStore.ts and tests, i18n.ts and test, main.tsx, routes/__root.tsx, tripStore.ts, theme.test.tsx, persistedData.characterization.test.ts.
- **Decisions/deviations:** Overlap check initially stopped on Phase 8 main.tsx; its recorded provenance was confirmed before work resumed.
- **Next-phase context:** Settings use factory and explicit flags; timezone conversion next.

## Phase 10: Timezone store
- **Status:** COMPLETED
- **Objective:** Move `timezoneStore.ts` to the factory with the logical sync split (D30) and validation.
- **Dependencies:** Phase 7 completed.

### Tasks
- [x] `src/store/timezoneStore.ts`: add `deletedAt?: string | null` to `TrackedZone`. Replace `create(persist(...))` with `createPersistedStore<TimezoneStore, {localTz: string; trackedZones: TrackedZone[]}>({ id: 'timezone', version: 0, scope: { localTz: 'device-local', trackedZones: 'sync' }, partialize: (s) => ({ localTz: s.localTz, trackedZones: s.trackedZones }), validate }, (set) => ({ ...existing creator body unchanged }))`.
- [x] `validate(persisted, current)`: `readRecord`; `localTz` must be a non-empty string else the current value; `trackedZones` must be an array else the current value; keep items that are records with string `id` and string `tz`, spread-copied with `label` repaired to a string (else ''), `order` repaired to the index when not finite, `displayMode` ('analog' or 'digital', else 'digital'), `detailLevel` ('compact' or 'detailed', else 'compact'), `showUTC` / `showDate` / `showSeconds` repaired to false when not boolean; drop other items with an `entry-dropped` issue at path `trackedZones[<i>]`.
- [x] Export `selectSyncedTimezone = (s: {trackedZones: TrackedZone[]}) => ({ trackedZones: s.trackedZones })` and `selectDeviceTimezone = (s: {localTz: string}) => ({ localTz: s.localTz })` with a comment that they return fresh objects and must not be used as React selectors without `useShallow`.
- [x] Tests in `src/store/timezoneStore.test.ts`: 'junk tracked zones are repaired or dropped', 'v160 timezone fixture loads unchanged and a second rehydrate writes nothing', 'timezone scope map is per field'. Update other tests per rule E2. Replace the Phase 1 todo 'timezone: an unparseable value is quarantined and defaults load' with a real test.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Envelope and key unchanged; v160 timezone data loads unchanged | Mandatory | `npx vitest run src/store/timezoneStore.test.ts` | PASS: timezoneStore suite 8 tests. |
| Junk zones repaired or dropped with issues; unparseable value quarantined | Mandatory | The named tests pass | PASS: malformed zone and quarantine tests. |
| Timezone UI tests still pass | Mandatory | `npx vitest run src/features/timezone` | PASS: timezone UI suite 10 files, 37 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 147 files, 1518 passed, 6 todo. |

### Scope & Diff Guardrails
- Edit only `src/store/timezoneStore.ts` and test files.

### Phase Record
- **Artifacts created/modified:** src/store/timezoneStore.ts, timezoneStore.test.ts, persistedData.characterization.test.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Timezone scope split and validation ready; identity modules next.

## Phase 11: Trip identity modules (pure)
- **Status:** COMPLETED
- **Objective:** Add the metadata types and the pure functions of D1, D3, D4, D8, D14, D37 with tests. No runtime behavior changes.
- **Dependencies:** Phases 2 and 3 completed.
- **Exit Deliverable:** `TripMeta`, `meta.ts`, `identity.ts`, `migrate.ts` for Phases 12, 16-20.

### Tasks
- [x] `src/store/types.ts`: add `export const TRIP_DOC_SCHEMA_VERSION = 2`, `export interface TripMeta` (D1) and `meta?: TripMeta` on `TripSnapshot`. Update the Phase 2 compile-time check in `src/lib/tripDocument/fields.test.ts` to `toEqualTypeOf<TripContentField | 'meta'>()`.
- [x] Create `src/lib/tripDocument/meta.ts`: `UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`; `newUuid()` (wraps `crypto.randomUUID()`); `isValidTripMeta(x: unknown): x is TripMeta` (record; uuid matches `UUID_RE`; `createdAt` / `updatedAt` null or `isIsoTimestamp`; `revision` integer >= 0; `schemaVersion` positive integer; `forkedFrom` null or matches `UUID_RE`; `deletedAt` absent, null or ISO); `createTripMeta(now)` (D4); `legacyTripMeta({uuid, updatedAt})` (D3, schemaVersion current); `forkTripMeta(source: TripMeta, now)` (D9); `bumpTripMeta(meta, now)` (D5); `repairTripMeta(raw: unknown, now: string): Normalized<TripMeta>` (a non-record returns `createTripMeta(now)` with one issue; otherwise per field: invalid uuid becomes a new uuid, invalid timestamps become null, `revision` not an integer >= 0 becomes 0, invalid `forkedFrom` becomes null, `schemaVersion` not a positive integer or lower than current becomes the current version, a positive integer greater than current is kept; each repaired field adds a `meta-repaired` issue at path `meta.<field>`); `ensureTripMeta(snapshot: TripSnapshot, now: string): TripSnapshot & {meta: TripMeta}` (returns the snapshot unchanged when `isValidTripMeta(snapshot.meta)`, else `{...snapshot, meta: repairTripMeta(snapshot.meta, now).value}` with `meta` as the last key); `export type Tombstone = { kind: 'trip' | 'slot' | 'zone'; id: string; deletedAt: string }` with a comment stating nothing reads or writes it.
- [x] Create `src/lib/tripDocument/identity.ts`: `TripRef = {tripId: string; uuid?: string}`, `refOfSnapshot(s: {tripId: string; meta?: {uuid: string}}): TripRef`, `refOfSlot(slot: {tripId?: string; data: TripSnapshot}): TripRef` (uses `slot.data.meta?.uuid` and `slot.tripId ?? slot.data.tripId`), `sameTrip(a, b)` per D8 (an empty-string uuid counts as absent).
- [x] Create `src/lib/tripDocument/migrate.ts`: `migrateTripDocument(raw: unknown, ctx: {peerUuid?: (tripId: string) => string | undefined; fallbackUpdatedAt?: string | null; now: string}): {kind: 'ok'; doc: Record<string, unknown>; changed: boolean; issues: DataIssue[]} | {kind: 'unsupported'; schemaVersion: number} | {kind: 'invalid'}`. Non-record means `invalid`. Copy the record; delete `theme` (changed). No `meta` key (or undefined): `uuid = ctx.peerUuid?.(String(doc.tripId)) ?? newUuid()`, `doc.meta = legacyTripMeta({uuid, updatedAt: isIsoTimestamp(ctx.fallbackUpdatedAt) ? ctx.fallbackUpdatedAt : null})`, issue `meta-created`. Meta present: if it is a record whose numeric `schemaVersion` exceeds `TRIP_DOC_SCHEMA_VERSION` return `unsupported`; otherwise `repairTripMeta`; replace `doc.meta` and mark changed only when `JSON.stringify` differs. Content is NOT validated here. When nothing changed return `doc: raw` (the same reference) and `changed: false`.
- [x] Export all of these from `src/lib/tripDocument/index.ts`.
- [x] Tests in `src/lib/tripDocument/`: `meta.test.ts` ('createTripMeta has null updatedAt and revision 0', 'legacyTripMeta never uses the current time', 'forkTripMeta sets forkedFrom and a new uuid', 'bumpTripMeta increments revision and sets updatedAt', 'repairTripMeta repairs each invalid field and never invents timestamps', 'ensureTripMeta keeps valid meta and appends meta last', 'isValidTripMeta rejects bad uuids revisions and timestamps'); `identity.test.ts` ('sameTrip compares uuids when both exist', 'sameTrip falls back to tripId when either uuid is missing', 'refOfSlot uses data meta uuid and the slot tripId'); `migrate.test.ts` ('adds legacy meta and strips theme', 'is idempotent: a second call returns changed false and the same uuid', 'adopts the peer uuid', 'returns unsupported for a newer document schema', 'legacy backfill never uses now for timestamps', 'uses a valid fallbackUpdatedAt and ignores an invalid one', 'returns invalid for a non-record').

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Metadata constructors, bump, fork and repair behave per D1-D5, D9 | Mandatory | `npx vitest run src/lib/tripDocument/meta.test.ts` | PASS: metadata suite. |
| `sameTrip` matrix correct | Mandatory | `npx vitest run src/lib/tripDocument/identity.test.ts` | PASS: identity suite. |
| `migrateTripDocument` idempotent, peer-aware, rejects newer documents | Mandatory | `npx vitest run src/lib/tripDocument/migrate.test.ts` | PASS: migration suite; combined 17 tests across three files. |
| Only `types.ts`, `fields.test.ts`, `index.ts` modified among existing files | Mandatory | `git status --short` | PASS: scope review: types.ts, fields.test.ts, index.ts plus six new identity files. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 150 files, 1535 passed, 6 todo. |

### Scope & Diff Guardrails
- Pure modules only; no store file other than `src/store/types.ts` is edited.

### Phase Record
- **Artifacts created/modified:** src/store/types.ts; src/lib/tripDocument/fields.test.ts, index.ts, meta.ts, identity.ts, migrate.ts and their tests.
- **Decisions/deviations:** None yet
- **Next-phase context:** Pure identity and migration exports ready for trip store integration.

## Phase 12: Trip store on the factory with metadata and migration
- **Status:** COMPLETED
- **Objective:** `tripStore.ts` uses `createPersistedStore`; `meta` exists, persists, survives reload, is outside undo history; legacy trip data migrates once with backup and idempotent write-back.
- **Dependencies:** Phases 4, 9 and 11 completed (slots migrate before the trip at runtime because `tripStore.ts` imports `saveSlotStore.ts`; this phase handles both orders).

### Tasks
- [x] State: add `meta: TripMeta` and `adoptMeta: (meta: TripMeta) => void` to `TripStore`; `initialState.meta = createTripMeta(new Date().toISOString())`; `adoptMeta: (meta) => set({ meta })`. `resetTrip` sets `meta: createTripMeta(new Date().toISOString())` in its `set` payload. `getSnapshot` returns `{ ...pickTripContent(get()), meta: get().meta }`.
- [x] Replace `create<TripStore>()(persist(creator, {...}))` with `createPersistedStore<TripStore, TripContent & {meta: TripMeta}>(config, creator)` keeping the creator body (all actions) unchanged. Config: id 'trip', version 0, scope 'sync', `partialize: (s) => ({ ...pickTripContent(s), meta: s.meta })`, `onHydrated: (s) => s.markClean()`. Remove the `persist` import and the `name`, `onRehydrateStorage` options.
- [x] `validate(persisted, current)`: the Phase 4 merge logic (non-record handling, theme strip, `normalizeTripDocument`, 13 content fields) plus `meta`: `isValidTripMeta(raw.meta) ? raw.meta : current.meta`, with a `meta-invalid` issue (action defaulted) only when `raw.meta` is present but invalid.
- [x] `needsMigration(state)`: `'theme' in state || !isValidTripMeta(state.meta) || state.meta.schemaVersion < TRIP_DOC_SCHEMA_VERSION`. `migrate(state, _v, ctx)`: if `state.theme` is 'light' or 'dark' call `adoptLegacyTheme(state.theme)` (import from `./settingsStore`); `peerUuid(tripId)` scans `ctx.peer('saveSlots')?.slots` (when it is an array) for the first record whose `data.tripId === tripId` and whose `data.meta.uuid` matches `UUID_RE`, returning that uuid; call `migrateTripDocument(state, {peerUuid, now: ctx.now()})`; `unsupported` returns `{kind: 'unsupported', reason: 'trip meta schema is newer'}`; `invalid` returns `{kind: 'ok', state: {}, issues: [], quarantine: [{reason: 'invalid-trip', raw: state}]}`; `ok` returns `{kind: 'ok', state: result.doc, issues: result.issues}`.
- [x] `loadSnapshot`: compute `const meta = ensureTripMeta(snapshot, new Date().toISOString()).meta` and add `meta` to the same `set` payload (no bump). `src/store/types.ts` is already updated. Keep `markClean`, `markCleanForUndo`, `restoreCleanBaseline` unchanged.
- [x] `src/store/saveSlotStore.ts` (meta part only, D27 part 1): in `sanitizeSnapshot` capture `const meta = sanitized.meta`, `delete sanitized.meta` near the top, and after the `extraCurrencies` step re-add `if (meta !== undefined) sanitized.meta = meta` as the last statement before `return`. Add `comparisonProjection(snapshot: TripSnapshot): TripSnapshot` = `const copy = sanitizeSnapshot(snapshot); delete copy.meta; return copy;` and make `snapshotsEqual` compare `JSON.stringify(comparisonProjection(a)) === JSON.stringify(comparisonProjection(b))`. Add a test that a slot and a live snapshot differing only in `meta` compare equal.
- [x] Tests (`src/store/tripStore.test.ts` and `src/store/persistedData.characterization.test.ts`): 'migrates a v1.6.0 trip once: meta added, backup written, content unchanged' (seed `V160_TRIP`; after `rehydrate()` `readPersisted` shows a valid `meta`, key `travel-toolkit-backup-v1.6:travel-toolkit-trip-data` exists, `getSnapshot()` minus `meta` equals `V160_TRIP`); 'two further rehydrations keep the same uuid and perform no write' (spy `Storage.prototype.setItem` after the first rehydrate; zero calls); 'meta is not part of undo history' (edit, `undo()`, uuid unchanged); 'a legacy trip theme is adopted by settings when the trip rehydrates first' (set `useSettingsStore.setState(useSettingsStore.getInitialState(), true)`, seed `LEGACY_TRIP_THEME_ONLY`, `rehydrate()`, expect `themePreference` 'dark'). Enable Phase 1 todos 'trip: a newer envelope is left untouched and later writes are blocked' (seed `CORRUPT_TRIP_ENVELOPE_99`; defaults load; raw value unchanged; quarantine entry present; after `setTripName('X')` raw still unchanged) and 'trip: an unparseable value is quarantined and defaults load'. Update existing tests that assert raw trip JSON, `getSnapshot()` equality or `SaveSlot` data to account for `meta` per rule E2 (`useTripSaveStatus.test.ts` and `saveSlotStore.test.ts` only if they fail).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| v1.6.0 trip migrates once with a backup; nothing lost; uuid stable across rehydrations with no writes | Mandatory | `npx vitest run src/store/tripStore.test.ts -t "migrates a v1.6.0 trip once"` and `-t "keep the same uuid"` | PASS: targeted migration, backup and stable-uuid tests. |
| `meta` is outside `HistorySnapshot` and undo | Mandatory | `grep -n "meta" src/store/tripStore.ts` shows no `meta` in `HistorySnapshot` or `snapshotOf`; test 'meta is not part of undo history' passes | PASS: code review and undo metadata test. |
| Newer envelope and unparseable trip values are quarantined and never overwritten | Mandatory | The two enabled Phase 1 tests pass | PASS: two quarantine tests enabled. |
| Legacy theme handed to settings in the reverse hydration order | Mandatory | Test 'a legacy trip theme is adopted by settings when the trip rehydrates first' passes | PASS: legacy theme reverse hydration test. |
| Phase 1 characterization tests still green | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts` | PASS: characterization suite, 26 passing and 4 todo. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 150 files, 1544 passed, 4 todo. Initial run exposed SaveDataPanel metadata expectations, updated per E2. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build; existing chunk-size warning. |

### Scope & Diff Guardrails
- Edit `src/store/tripStore.ts`, the `sanitizeSnapshot`/`snapshotsEqual` part of `src/store/saveSlotStore.ts`, and tests. Do not edit `settingsStore.ts` (only import `adoptLegacyTheme`). No bump logic yet (Phase 13). Do not touch `types.ts` here.

### Phase Record
- **Artifacts created/modified:** tripStore.ts, saveSlotStore.ts comparison/sanitize, tripStore and saveSlotStore tests, persistedData.characterization.test.ts, SaveDataPanel.test.tsx metadata expectations.
- **Decisions/deviations:** Added metadata to SaveDataPanel live snapshot expectations after initial full-suite failures, per E2.
- **Next-phase context:** Trip metadata migration complete; Phase 13 adds hydration guard and revision bumps.

## Phase 13: History subscriber - rehydrate guard, bump rule, migration hardening tests
- **Status:** COMPLETED
- **Objective:** Implement D38 (rehydrate guard) and D5/D6 (revision and updatedAt bump) in `tripStore.ts`, then lock the migration behavior with hardening tests.
- **Dependencies:** Phase 12 completed.

### Tasks
- [x] In `src/store/tripStore.ts` declare `let hydrating = false` next to the other module flags (above the store creation). Add `onBeforeHydrate: () => { hydrating = true; }` and `onHydrateSettled: () => { hydrating = false; }` to the factory config. In the history subscriber change the first line to `if (applyingHistory || suppressHistory || hydrating) return;`.
- [x] Bump in the subscriber: add `let recorded = false` before the `if (didChange && state !== previous)` block, set `recorded = true` inside it (the branch that does `past.push`); change the final condition to `if (recorded || (didChange && (!state.canUndo || state.canRedo)) || state.isDirty !== expectedDirty)`; the `setState` payload becomes `{ ...(didChange ? { canUndo: past.length > 0, canRedo: false } : {}), ...(recorded ? { meta: bumpTripMeta(state.meta, new Date().toISOString()) } : {}), isDirty: expectedDirty }`.
- [x] In `undo()` and `redo()` add `meta: bumpTripMeta(get().meta, new Date().toISOString())` to the `set({...})` payload, each preceded by the comment `// D6: history navigation counts as an edit for sync`.
- [x] Bump tests (new file `src/store/tripMetaBump.test.ts`, fake timers with `vi.useFakeTimers()` and `vi.setSystemTime`): 'each action family bumps revision by exactly 1' (one representative action per family: `setTripName`, `addCouple`, `renameCouple`, `addNonPayingTraveller`, `addCost`, `editCost`, `addStop`, `addExtraCurrency`, `setExchangeRate`, `setTripDates`, `setRegion`, `setTargetCurrency`, `setGlobalMarkup`); 'an action that changes nothing does not bump' (`setTripName` with the same name, `renameCouple` with a missing id); 'hydrateExchangeRates, loadSnapshot, resetTrip, markClean, adoptMeta and a repairable rehydrate do not bump'; 'undo and redo each bump by 1 and move updatedAt forward'; 'uuid and createdAt never change across edits'; 'rehydrate does not change canUndo or the history'.
- [x] Hardening tests (add to `src/store/persistedData.characterization.test.ts`): 'a stale writer that removes meta re-migrates and keeps the slot-held uuid' (with `V160_SLOTS` migrated state is not available yet, so assert only that meta is re-added and no content is lost); 'second tab: rehydrating again after migration yields the same uuid without writing'; 'trip meta with a newer document schema leaves the key untouched, quarantines it and blocks later writes'; 'write failure during migration loads the migrated state in memory and leaves the old raw value'.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Bump happens only on recorded edits and undo/redo | Mandatory | `npx vitest run src/store/tripMetaBump.test.ts` | PASS: tripMetaBump tests. |
| `persist.rehydrate()` never records history or bumps | Mandatory | Test 'rehydrate does not change canUndo or the history' and 'hydrateExchangeRates, loadSnapshot, resetTrip, markClean, adoptMeta and a repairable rehydrate do not bump' pass | PASS: hydration/no-bump tests. |
| Migration hardening cases hold | Mandatory | `npx vitest run src/store/persistedData.characterization.test.ts` (the four hardening tests) | PASS: characterization hardening cases. |
| Existing history tests untouched and green | Mandatory | `npx vitest run src/store/tripStore.test.ts` | PASS: tripStore suite; 103 focused tests total. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1554 passed, 4 todo; prior run had blog timeout. |

### Scope & Diff Guardrails
- Edit only `src/store/tripStore.ts` and tests. The two D6 comment lines must exist (`grep -n "D6: history navigation" src/store/tripStore.ts` returns 2 lines).

### Phase Record
- **Artifacts created/modified:** src/store/tripStore.ts, tripMetaBump.test.ts, persistedData.characterization.test.ts.
- **Decisions/deviations:** Newer document schema is flagged for migration so it is quarantined rather than silently accepted.
- **Next-phase context:** Revision and hydration behavior complete; exchange-rate provenance next.

## Phase 14: Exchange-rate provenance
- **Status:** COMPLETED
- **Objective:** Record where each fetched rate came from (D32) without creating history, dirtiness or revision bumps.
- **Dependencies:** Phase 13 completed.

### Tasks
- [x] `src/store/types.ts`: add `export type RateSource = 'frankfurter'`, optional `fetchedAt?: string | null; asOf?: string | null; source?: RateSource | null` on `ExchangeRate`, and `export interface RateRefresh { rates: Record<string, number>; fetchedAt: string; updatedAt: string; source?: RateSource }`.
- [x] `src/store/tripStore.ts`: change the interface and implementation to `hydrateExchangeRates: (refresh: RateRefresh) => void`. Keep the loop over `Object.entries(refresh.rates)` (skip 'USD'). For an existing non-overridden entry set `{...entry, rateToUSD: 1 / rate, fetchedAt: refresh.fetchedAt, asOf: refresh.updatedAt || null, source: refresh.source ?? 'frankfurter'}`; for a new entry push `{currency, rateToUSD: 1 / rate, isOverridden: false, fetchedAt: refresh.fetchedAt, asOf: refresh.updatedAt || null, source: refresh.source ?? 'frankfurter'}`; overridden entries are untouched; `suppressHistory` handling unchanged.
- [x] `src/components/CostSummary/CostSummary.tsx` line 62: call `hydrateExchangeRates(tripRatesQuery.data)` (whole object; `fetchCurrencySnapshot` is unchanged).
- [x] `src/lib/tripDocument/validateFields.ts` `normalizeExchangeRates`: when a kept entry has provenance keys, validate them: `fetchedAt` must satisfy `isIsoTimestamp` else null; `asOf` must be a valid date-only string else null; `source` must equal 'frankfurter' else null. Never add these keys when absent.
- [x] `src/store/saveSlotStore.ts` `comparisonProjection`: also strip provenance from each rate: `copy.exchangeRates = copy.exchangeRates.map((rate) => { const stripped = { ...rate }; delete stripped.fetchedAt; delete stripped.asOf; delete stripped.source; return stripped; })`.
- [x] Create the test helper `rateRefresh(rates: Record<string, number>): RateRefresh` in `src/store/persistTestHelpers.ts` returning `{ rates, fetchedAt: '2026-11-11T09:00:00.000Z', updatedAt: '2026-11-10' }`. Update the call sites: `src/store/tripStore.test.ts` (lines ~253, 259, 262, 273, 317 and any other `hydrateExchangeRates({` call) to `hydrateExchangeRates(rateRefresh({ ... }))`; `src/components/CoupleCard/CoupleCard.test.tsx` (lines ~390, 413, 422, 441, 472) likewise; `src/components/CostSummary/CostSummary.test.tsx`: the `mockImplementationOnce` parameter becomes `(refresh: { rates: Record<string, number> })` using `refresh.rates.JPY!`; `toHaveBeenCalledWith({ EUR: 0.8, JPY: 150 })` becomes `toHaveBeenCalledWith(expect.objectContaining({ rates: { EUR: 0.8, JPY: 150 } }))`; in 'FE-SUM-006' use `toHaveBeenCalledWith(expect.objectContaining({ rates }))`.
- [x] New tests: in `tripStore.test.ts` 'hydrateExchangeRates writes fetchedAt asOf and source on non-overridden rates', 'overridden rates get no provenance', 'a refresh does not set isDirty, add an undo step or bump meta', 'rates without provenance load unchanged and no keys are added'; in `validateFields.test.ts` 'invalid provenance becomes null and absent provenance stays absent'; in `saveSlotStore.test.ts` 'snapshotsEqual is true across a refresh that changes only provenance'; in `CostSummary.test.tsx` 'passes the whole query data to hydrateExchangeRates'.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Provenance present on fetched non-overridden rates only | Mandatory | `npx vitest run src/store/tripStore.test.ts -t "hydrateExchangeRates"` | PASS: hydrateExchangeRates focused tests, 10. |
| Refresh creates no dirty flag, undo step or revision bump | Mandatory | Test 'a refresh does not set isDirty, add an undo step or bump meta' passes | PASS: no dirty, undo or bump regression test. |
| Legacy rates stay unknown; slot equality ignores provenance | Mandatory | The legacy-load test and 'snapshotsEqual is true across a refresh...' pass | PASS: legacy rate and provenance-insensitive slot comparison tests. |
| Call sites updated, content assertions intact | Mandatory | `npx vitest run src/components/CostSummary src/components/CoupleCard` | PASS: CostSummary and CoupleCard, 52 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1561 passed, 4 todo; initial run had blog timeout. |

### Scope & Diff Guardrails
- `fetchCurrencySnapshot` and `useTripRates` are not edited. No physical backfill of provenance on load.

### Phase Record
- **Artifacts created/modified:** src/store/types.ts, tripStore.ts, saveSlotStore.ts and tests; persistTestHelpers.ts; tripDocument/validateFields.ts and test; CostSummary and CoupleCard call sites/tests.
- **Decisions/deviations:** None yet
- **Next-phase context:** Provenance available; save-slot factory conversion next.

## Phase 15: Save-slot store on the factory (slot data model unchanged)
- **Status:** COMPLETED
- **Objective:** Move `saveSlotStore.ts` to `createPersistedStore` with the existing v1 slot model, adding quarantine of invalid and overflow slots, backup before migration and removal of the unconditional rewrite.
- **Dependencies:** Phases 5, 7 and 12 completed.

### Tasks
- [x] `src/store/saveSlotStore.ts`: replace `create(persist(...))` with `createPersistedStore<SaveSlotStore, {slots: Array<SaveSlot | null>; labels: string[]}>({ id: 'saveSlots', version: 1, scope: 'sync', partialize: (s) => ({ slots: s.slots, labels: s.labels }), validate, needsMigration, migrate }, creator)` keeping the creator body unchanged. Delete `persistNormalizedSlots` and its assignment, the `onRehydrateStorage` option, the `merge` and `migrate` persist options.
- [x] Add `function classifySlot(raw: unknown): 'null' | 'keep' | 'invalid'`: `null`/`undefined` means 'null'; a record whose `data` is a record and for which `hasRequiredTripShape(sanitizeSnapshot(raw.data as TripSnapshot))` is true means 'keep'; everything else 'invalid'.
- [x] `needsMigration(state)`: true when `state.slots` is not an array, or its length exceeds `MAX_SAVE_SLOTS`, or any entry at index below `MAX_SAVE_SLOTS` classifies 'invalid', or any 'keep' entry's `data` is a record containing a `theme` key. `migrate(state)`: build `slots` of length `MAX_SAVE_SLOTS`: 'null' stays null; 'keep' stays as the raw record, except that a copy of `data` without `theme` replaces `data` when it had one; 'invalid' becomes null and adds a quarantine entry `{reason: 'invalid-slot', raw: {slotIndex: index, slot: raw}}`; every non-null entry at index >= `MAX_SAVE_SLOTS` adds `{reason: 'slot-overflow', raw: {slotIndex: index, slot: raw}}`; a non-array `slots` value (when defined) adds `{reason: 'slots-not-array', raw: <value>}` and yields all-null slots; `labels` is copied as is. Return `{kind: 'ok', state: {...state, slots, labels}, issues: [], quarantine}`.
- [x] `validate(persisted, current)`: `readRecord`, then `return {value: {...current, ...normalizePersistedSaveSlotState({slots, labels})}, issues}` using the existing exported `normalizePersistedSaveSlotState` (keep it exported and behaviorally unchanged: it still maps invalid entries to null and keeps entries whose `schemaVersion` is any number).
- [x] Replace the Phase 1 todos with real tests in `persistedData.characterization.test.ts`: 'saveSlots: a slot with schema 99 stays in place and in storage' (seed `CORRUPT_SLOTS`; slot 0 present with `schemaVersion` 99; after a later `saveToSlot(2, ...)` storage still contains that slot with schema 99); 'saveSlots: an invalid slot is quarantined' (quarantine entry reason 'invalid-slot', backup key exists); 'saveSlots: a slot beyond the slot limit is quarantined' (reason 'slot-overflow'); 'saveSlots: an unparseable value is quarantined and defaults load'. Add to `saveSlotStore.test.ts`: 'valid v1 slots load with no storage write', 'v160 slots load unchanged and a second rehydrate writes nothing'. The existing test 'rewrites legacy slot themes out of localStorage during hydration' must stay green unchanged (it is satisfied by the `theme` rule in `needsMigration`).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| No slot is silently dropped: invalid and overflow slots are quarantined; newer-schema slots stay in place | Mandatory | The four enabled tests in `persistedData.characterization.test.ts` pass | PASS: four save-slot quarantine and newer schema tests. |
| v1 slots load unchanged without a rewrite; legacy slot themes still removed from storage | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts` | PASS: saveSlotStore tests and v1 repeat hydration. |
| Undo contract for slots intact (actions still replace `slots` / `labels` by reference) | Mandatory | `npx vitest run src/store/slotUndo.test.ts` | PASS: slotUndo suite. |
| UI tests green | Mandatory | `npx vitest run src/components/SaveDataPanel src/components/TripToolbar src/components/Topbar` | PASS: focused store and UI command, 15 files, 285 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1567 passed. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build, prerender 18 routes; existing chunk-size warning. |

### Scope & Diff Guardrails
- Slot persisted shape and `SAVE_SLOT_SCHEMA_VERSION` (still 1) are unchanged in this phase. Edit only `saveSlotStore.ts` and tests.

### Phase Record
- **Artifacts created/modified:** src/store/saveSlotStore.ts, saveSlotStore.test.ts, persistedData.characterization.test.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Factory conversion completed; Phase 16 introduces v2 slot schema.

## Phase 16: Save-slot schema v2 and migration
- **Status:** COMPLETED
- **Objective:** Introduce the v2 slot model (D11, D12, D13): `id`, `origin`, `sortOrder`, document `meta` in slot data, derived summary fields no longer stored, one-time idempotent migration with backup.
- **Dependencies:** Phases 11, 12, 14 and 15 completed.

### Tasks
- [x] `src/store/types.ts`: set `SAVE_SLOT_SCHEMA_VERSION = 2`; add `export type SlotOrigin = 'local' | 'cloud'`, `isReadableSlotSchema(v: unknown): v is number` (integer, 1 <= v <= `SAVE_SLOT_SCHEMA_VERSION`), `export interface PersistedSlotV2 { id: string; slotIndex: number; schemaVersion: number; label: string; savedAt: string; origin: SlotOrigin; sortOrder: number; data: TripSnapshot }`; `SaveSlot` gains required `id: string`, `origin: SlotOrigin`, `sortOrder: number` and optional `deletedAt?: string | null`.
- [x] Run `npx tsc -b`. Fix every `SaveSlot` literal it reports by adding `id: 'slot-<slotIndex>'`, `origin: 'local'`, `sortOrder: <slotIndex>`: `src/components/SaveDataPanel/slotDetailsFixtures.ts` (`makeSlot`), `SlotCard.test.tsx`, `src/components/TripToolbar/TripToolbar.test.tsx`, `src/store/saveSlotStore.test.ts`, `tripExtraCurrencies.test.ts`, `tripStops.test.ts`, `tripStore.test.ts`, `useTripSaveStatus.test.ts`, plus any other file `tsc` reports. Leave fixture `schemaVersion: 1` values as they are. Where a test uses `schemaVersion: 2` to mean "unsupported" (`SlotCard.test.tsx` lines ~258 and ~270, `slotDetails.test.ts` lines ~69 and ~89, `SlotDetailsDrawer.test.tsx` line ~67, `useSlotDetails.test.tsx` line ~175) change that number to 99. In `tripExtraCurrencies.test.ts` (line ~164) and `tripStops.test.ts` (line ~233) change `expect(SAVE_SLOT_SCHEMA_VERSION).toBe(1)` to `.toBe(2)` (the only assertion value that may change) and update the test title text from "at 1" to "at 2".
- [x] `src/store/saveSlotStore.ts`: export `deriveSlotSummary(data: TripSnapshot)` returning `{tripId: data.tripId, tripName: data.tripName, coupleCount: data.couples.length, costCount: data.costs.length, targetCurrency: data.targetCurrency}` (the exact expressions `saveToSlot` uses today) and use it in `saveToSlot`, `saveCopyToSlot` (through `saveToSlot`), `renameSlotTrip` and slot hydration. Add `isNewerSlotSchema(v: unknown): v is number` (`typeof v === 'number' && v > SAVE_SLOT_SCHEMA_VERSION`).
- [x] `partialize`: `slots.map(toPersisted)` where `toPersisted(slot)` returns null for null, returns the slot object unchanged when `isNewerSlotSchema(slot.schemaVersion)`, otherwise returns `{id, slotIndex, schemaVersion, label, savedAt, origin, sortOrder, data}` only (the five derived fields are not stored).
- [x] `needsMigration(state)`: true when `slots` is not an array, or its length exceeds `MAX_SAVE_SLOTS`, or any non-null entry is a record that is not newer-schema and has any of: classifies 'invalid'; `schemaVersion` not equal to 2; a non-string or empty `id`; `origin` not 'local'; `sortOrder` not a finite number; `data.meta` failing `isValidTripMeta`; `data` containing `theme`; a `tripId` key present on the slot (stored derived fields). `migrate(state, _v, ctx)` per slot index below `MAX_SAVE_SLOTS`: null stays null; not a record or 'invalid' becomes null plus quarantine `{reason: 'invalid-slot', raw: {slotIndex, slot}}`; newer schema is kept verbatim; otherwise build a v2 record `{id: existing non-empty string id ?? ctx.newUuid(), slotIndex: index, schemaVersion: 2, label: <slot label string, else labels[index], else default>, savedAt: <string, else ctx.now()>, origin: 'local', sortOrder: index, data}` where `data = migrateTripDocument(sanitizeSnapshot(raw.data), {peerUuid, fallbackUpdatedAt: savedAt, now: ctx.now()})`: result `ok` uses `doc`; `unsupported` keeps the whole raw slot verbatim; `invalid` quarantines and nulls. `peerUuid(tripId)` returns `ctx.peer('trip')`'s `meta.uuid` (valid per `UUID_RE`) when that trip state has the same `tripId`, and only for the FIRST slot processed with that tripId (track handed-out tripIds in a local Set). Overflow entries (index >= `MAX_SAVE_SLOTS`) are quarantined with reason 'slot-overflow'. `labels` handling unchanged.
- [x] `validate`: rebuild in-memory slots with `normalizePersistedSaveSlotState` adapted: for a readable slot produce `{...persistedFields, ...deriveSlotSummary(data), slotIndex: i, sortOrder: i, origin: 'local', id: <string id, else newUuid()>}` (the `newUuid()` branch is only reachable from direct calls; D7); for a slot with `isNewerSlotSchema` produce `{...raw, id: string or 'unavailable-<i>', slotIndex: i, sortOrder: i, origin: 'local', tripId: String(raw.tripId ?? raw.data?.tripId ?? ''), tripName: likewise, coupleCount: 0, costCount: 0, targetCurrency: '', data: raw.data as TripSnapshot}` (verbatim data, never null for a slot the migration kept).
- [x] `migrateSlot` (used by `loadFromSlot`): return null when `!isReadableSlotSchema(slot.schemaVersion)` or `(slot.data.meta?.schemaVersion ?? 0) > TRIP_DOC_SCHEMA_VERSION`; otherwise `{...slot, data: sanitizeSnapshot(slot.data)}`. `src/components/SaveDataPanel/slotDetails.ts` line 72: `if (!isReadableSlotSchema(slot.schemaVersion) || (slot.data.meta?.schemaVersion ?? 0) > TRIP_DOC_SCHEMA_VERSION) return { unavailable: 'schema' }` (update the imports).
- [x] Actions: `saveToSlot` stores `ensureTripMeta(snapshot, now)` (via `sanitizeSnapshot`), keeps the target slot's existing `id` when occupied else `newUuid()`, sets `origin: 'local'`, `sortOrder: slotIndex`, `schemaVersion: SAVE_SLOT_SCHEMA_VERSION`; `swapSlots` reassigns both `slotIndex` and `sortOrder` by position (ids travel with the records); every action still replaces `slots` / `labels` by reference. Replace the comment at lines 33-35 with `// Slot record v2 and the sync contract are documented in docs/data-sync-readiness.md.`
- [x] Tests (`saveSlotStore.test.ts`, `persistedData.characterization.test.ts`): 'v160 slots migrate once: backup key, ids, origin local, sortOrder equals index, meta.updatedAt equals savedAt, derived fields absent from storage and present in memory'; 'working trip and slot 0 share a uuid in BOTH hydration orders' (use `localStorage.clear()`, seed trip and slots, then call `persist.rehydrate()` on slots then trip, and again on trip then slots; compare `getSnapshot().meta.uuid` with `slots[0].data.meta.uuid`); 'a second rehydrate writes nothing and ids are stable'; 'schema 99 slot stays in place and in storage after a later save to another slot'; 'invalid slot and a fourth slot appear in the quarantine key'; 'save to the same slot keeps uuid and id'; 'duplicate-label refusal unchanged'; 'swapSlots moves ids and reassigns sortOrder'; 'a slot whose document meta schema is newer is unavailable and not loadable'. Update remaining affected existing tests per rule E2.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| v1 slots readable and migrated once with a backup; derived fields not stored | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts -t "v160 slots migrate once"` | PASS: v160 slot migration test and 39 slot tests. |
| Working trip and first same-tripId slot share a uuid in both hydration orders; stable after write-back | Mandatory | Tests 'working trip and slot 0 share a uuid in BOTH hydration orders' and 'a second rehydrate writes nothing and ids are stable' pass | PASS: both hydration orders and stable-id tests. |
| Newer-schema slots kept; invalid and overflow slots quarantined; nothing dropped | Mandatory | Tests named in the tasks pass | PASS: newer schema, primitive invalid, overflow and future document raw preservation regression tests. |
| UI tests green with fixture-only edits | Mandatory | `npx vitest run src/components/SaveDataPanel src/components/TripToolbar src/components/Topbar` | PASS: named UI suites, 12 files, 213 tests; v1 display retained via explicit v1 fixture. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1574 passed. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build, 18 routes; existing chunk-size warning. |

### Scope & Diff Guardrails
- Edit `types.ts`, `saveSlotStore.ts`, `slotDetails.ts` and tests/fixtures only. No fork logic yet (Phase 17). The only assertion values changed are the two `toBe(1)` to `toBe(2)` edits and the `schemaVersion: 2` to `99` fixture meaning.

### Phase Record
- **Artifacts created/modified:** types.ts, saveSlotStore.ts, slotDetails.ts, affected tests and fixtures including characterization.
- **Decisions/deviations:** Updated v1 characterization expectations to assert v2 migration; v1 display test uses explicit v1 fixture. Review caught primitive-slot quarantine and future-document raw preservation defects, fixed with regression tests. During Phase 22 review the legacy slot fixture was restored to its true v1 shape; focused migration tests, type-check, full suite (155 files, 1610 tests), and build passed after correction.
- **Next-phase context:** Slot v2 migration complete; fork rules next.

## Phase 17: Fork rule
- **Status:** COMPLETED
- **Objective:** Implement D9: a trip saved to a second slot while another slot holds its uuid becomes a fork; copies always fork; the working trip adopts the fork through a bridge.
- **Dependencies:** Phase 16 completed.

### Tasks
- [x] `src/store/saveSlotStore.ts`: export `findSlotIndexByUuid(slots: Array<SaveSlot | null>, uuid: string | undefined, excludeIndex?: number): number` (returns -1 when `uuid` is undefined; matches `slot.data.meta?.uuid === uuid`). Export `registerWorkingTripBridge(bridge: {getUuid: () => string; adoptMeta: (meta: TripMeta) => void} | null): void` storing it in a module variable.
- [x] `saveToSlot`: after the existing duplicate-label refusal and after attaching meta, compute `homeIndex = findSlotIndexByUuid(slots, meta.uuid, slotIndex)`; when `>= 0` replace the snapshot meta with `forkTripMeta(meta, now)`; remember `adopted = forkMeta` only when `bridge?.getUuid() === originalUuid`. After the `set(...)` call, if `adopted` is set call `bridge.adoptMeta(adopted)`. Saving to the same slot index never forks.
- [x] `saveCopyToSlot`: set `copy.meta = forkTripMeta(ensureTripMeta(sourceSnapshot, now).meta, now)` right after `structuredClone` and before calling `saveToSlot`.
- [x] `src/store/tripStore.ts`: immediately after the store creation add `registerWorkingTripBridge({ getUuid: () => useTripStore.getState().meta.uuid, adoptMeta: (meta) => useTripStore.getState().adoptMeta(meta) })` (import from `./saveSlotStore`).
- [x] Tests in `saveSlotStore.test.ts` (register a fake bridge and reset it to `null` in `afterEach`) and `tripStore.test.ts` (real stores): 'save to another slot while the home slot holds the same uuid and the label differs stores a fork with forkedFrom' ; 'the working trip adopts the fork meta and is not dirty after markClean' ; 'saving a loaded slot trip back to the same slot keeps the uuid'; 'save copy forks with a new uuid and forkedFrom'; 'saving to an empty slot an unsaved trip keeps its uuid'; 'duplicate-label refusal unchanged'; 'slotUndo tests green' (run `npx vitest run src/store/slotUndo.test.ts`).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Fork rules hold for save-to-other-slot and save-copy; same-slot save keeps uuid | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts -t "fork"` and the same-slot test | PASS: fork and same-slot tests. |
| Working trip adopts the fork and is not dirty | Mandatory | Test named in the tasks passes in `tripStore.test.ts` | PASS: real working-trip bridge adoption test. |
| Duplicate-label refusal and slot undo unchanged | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts src/store/slotUndo.test.ts` | PASS: saveSlotStore and slotUndo, 49 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1579 tests; temporary duplicate-check experiment restored to tested implementation before handoff. |

### Scope & Diff Guardrails
- Edit `saveSlotStore.ts`, the bridge registration in `tripStore.ts`, and tests only. `saveSlotStore.ts` must not import `tripStore.ts`.

### Phase Record
- **Artifacts created/modified:** src/store/saveSlotStore.ts, tripStore.ts bridge registration and related tests.
- **Decisions/deviations:** Preserved existing duplicate trip-ID refusal; fork tests use different trip IDs as required.
- **Next-phase context:** Fork bridge ready; Phase 18 switches identity decisions.

## Phase 18: Same-trip decisions move from tripId to uuid
- **Status:** COMPLETED
- **Objective:** Replace the same-trip `tripId ===` comparisons at the verified seams with `sameTrip` (D8, D10, D36); the 6-digit rule and label-based duplicate checks stay.
- **Dependencies:** Phase 17 completed.

### Tasks (each is a mechanical replacement at the cited seam; change nothing else in these files)
- [x] `src/store/saveSlotStore.ts`: in `findRelatedOlderSlotIndex` replace `slot?.tripId === tripSnapshot.tripId` by `slot !== null && slot !== undefined && sameTrip(refOfSlot(slot), refOfSnapshot(tripSnapshot))` (keep `&& !snapshotsEqual(...)`); in `getTripSaveStatus` replace the `currentSlotIndex` lookup by `findSlotIndexByTrip(slots, refOfSnapshot(tripSnapshot))`. Add and export `findSlotIndexByTrip(slots, ref: TripRef, excludeIndex?)`. `findDuplicateTripId` and `findSlotIndexByTripId` stay label-based.
- [x] `src/store/tripStore.ts` `hasDuplicateSavedTripId(tripId)`: return true for a slot only when `slot?.tripId === tripId` AND NOT (`slot.data.meta?.uuid` is a non-empty string equal to `useTripStore.getState().meta?.uuid`). Use optional chaining on `meta` so mocked states without `meta` keep the old label-only behavior.
- [x] `src/store/importedTripGuard.ts`: rename the module variable to `guardedToken`, keep the exported function names, add `export function guardTokenOf(snapshot: {tripId: string; meta?: {uuid: string}}): string { return snapshot.meta?.uuid ?? snapshot.tripId; }`. `markImportedTripMatchesSlot(token)`, `getImportedTripGuard()` and `shouldConfirmFirstSave(token)` now take and compare that token. Update the comments to say "uuid (or trip ID when there is no uuid)".
- [x] `src/components/SaveDataPanel/saveActions.ts`: line 95 `shouldConfirmFirstSave(guardTokenOf(snapshot))`; line 103 `const guardedToken = getImportedTripGuard() === guardTokenOf(snapshot) ? guardTokenOf(snapshot) : null`; line 117 compare `guardTokenOf(current) === guardedToken` (replacing `current.tripId === guardedTripId`) and call `markImportedTripMatchesSlot(guardedToken)` at line 118; rename the local variable accordingly. Line 137 `findSlotIndexByTripId` stays (label-based). `saveCopy` keeps passing `[liveTripId]`.
- [x] `src/components/SaveDataPanel/useImportTrip.ts` lines 62-67: replace the `findSlotIndexByTripId(...) >= 0` test by `findSlotIndexByUuid(useSaveSlotStore.getState().slots, adjusted.meta?.uuid) >= 0`, calling `markImportedTripMatchesSlot(guardTokenOf(adjusted))` when true and `clearImportedTripGuard()` otherwise (update the import of `findSlotIndexByTripId` to `findSlotIndexByUuid` and add `guardTokenOf`).
- [x] `src/components/SaveDataPanel/usePanelMode.ts` line 4: `PickSource = 'live' | { slotIndex: number; tripId: string; uuid?: string }`.
- [x] `src/components/SaveDataPanel/SaveDataPanel.tsx`: select `const liveUuid = useTripStore((s) => s.meta?.uuid)` next to `tripId` (line 106). Define inside the component `const isLiveTrip = (slot: SaveSlot | null | undefined) => !!slot && sameTrip(refOfSlot(slot), { tripId, uuid: liveUuid })`. Replace: line 291 (`slot?.tripId !== source.tripId`) with `!slot || !sameTrip(refOfSlot(slot), { tripId: source.tripId, uuid: source.uuid })`; line 406 `slot.tripId === trip.tripId` with `sameTrip(refOfSlot(slot), { tripId: trip.tripId, uuid: trip.meta?.uuid })`; line 478 `slot?.tripId === tripId` with `isLiveTrip(slot)`; line 631 `isActiveTrip={slot?.tripId === tripId}` with `isActiveTrip={isLiveTrip(slot)}`; line 721 with `enterPick(isLiveTrip(menuSlotData) ? 'live' : { slotIndex: menuSlot, tripId: menuSlotData.tripId, uuid: menuSlotData.data.meta?.uuid }, 'copy')`. No other change to this file. Add the needed imports (`sameTrip`, `refOfSlot` from `@/lib/tripDocument`, `type SaveSlot`).
- [x] `src/components/SaveDataPanel/useSlotDetails.ts` line 44: `return \`${slot.data.meta?.uuid ?? slot.tripId}:${slot.savedAt}\`;`.
- [x] `src/store/useTripSaveStatus.ts`: add `meta: state.meta` to the selected snapshot object in the `useShallow` selector (after `tripEndDate`).
- [x] `Topbar.tsx` and `TripToolbar.tsx` already call `findRelatedOlderSlotIndex` / `getTripSaveStatus` with `getSnapshot()` (which now includes `meta`): make NO source change there.
- [x] New tests: `saveSlotStore.test.ts` 'changing tripId on a trip loaded from a slot keeps that slot as home (status unsaved-changes, same slot index)', 'a slot with the same label but a different uuid is not home'; `tripStore.test.ts` 'a trip can be renamed back to its own slot label', 'a different-uuid slot with that label is still refused as duplicate'; `importedTripGuard.test.ts` 'the guard token is the uuid when present and the tripId otherwise'; `saveActions.test.ts` 'the import guard triggers on a uuid match only'; `useTripSaveStatus.test.ts` 'home slot is found by uuid'. Update the other listed existing tests only per rule E2: `importedTripGuard.test.ts`, `saveActions.test.ts`, `usePanelMode.test.ts`, `useSlotDetails.test.tsx`, `useTripSaveStatus.test.ts`, `saveSlotStore.test.ts`, `tripStore.test.ts`, `SaveDataPanel.test.tsx`, `TripToolbar.test.tsx`, `Topbar.test.tsx`.
- [x] Sweep: run `grep -rnE "tripId\s*(===|!==)|(===|!==)\s*[A-Za-z.]*tripId" src --include=*.ts --include=*.tsx` excluding `*.test.*`. Record each remaining hit and one line of justification in the Phase Record. Allowed survivors: label-based duplicate checks (`findDuplicateTripId`, `findSlotIndexByTripId`, `hasDuplicateSavedTripId` label comparison, `TripToolbar.tsx` input comparison) and `FIELD_EQUALS` in `tripStore.ts`. Any other survivor: fix it with `sameTrip` or STOP if unsure.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Changing the 6-digit tripId of a slot-loaded trip keeps that slot as home | Mandatory | `npx vitest run src/store/saveSlotStore.test.ts -t "keeps that slot as home"` | PASS: home-slot identity test. |
| A trip can be renamed back to its own slot label; a different-uuid duplicate label is refused | Mandatory | The two tripStore tests named in the tasks pass | PASS: own-label and different-uuid duplicate tests. |
| Import guard keys on uuid | Mandatory | `npx vitest run src/store/importedTripGuard.test.ts src/components/SaveDataPanel/saveActions.test.ts` | PASS: importedTripGuard and saveActions suites. |
| Seam sweep done and survivors justified | Mandatory | grep output and justifications recorded in the Phase Record | PASS: sweep results and justifications recorded below. |
| UI tests green | Mandatory | `npx vitest run src/components` | PASS: npx vitest run src/components, 59 files, 797 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: final-state VITEST_MAX_WORKERS=1 npx vitest run, 151 files, 1586 tests. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build, 18 routes; existing chunk-size warning. |

### Scope & Diff Guardrails
- The 6-digit rule and duplicate-label toast text/behavior are unchanged. `saveActions.ts` line 137 stays label-based. No styling or markup change in `SaveDataPanel.tsx`.

### Phase Record
- **Artifacts created/modified:** saveSlotStore, tripStore, importedTripGuard, useTripSaveStatus, SaveDataPanel identity seams and associated tests/fixtures.
- **Decisions/deviations:** Sweep: tripStore:33 and saveSlotStore:265,274 retain label duplicate checks; TripToolbar:83,108 compare input drafts; identity.ts:15 implements fallback; validateFields:108 and saveSlotStore:192,352 check field types; saveSlotStore:354 coordinates legacy migration; importedTripGuard:21 compares identity revisions. UI fixtures were given explicit matching UUIDs.
- **Next-phase context:** Identity seams now use UUID; XLSX export follows.

## Phase 19: XLSX v2 - export
- **Status:** COMPLETED
- **Objective:** Export the nine identity and provenance rows in both layouts (D33) and bump `XLSX_SCHEMA_VERSION` to 2. Import is Phase 20.
- **Dependencies:** Phases 11 and 14 completed.

### Tasks
- [x] `src/lib/xlsx/types.ts`: `XLSX_SCHEMA_VERSION = 2`.
- [x] `src/lib/xlsx/constants.ts`: add `export const META_LABELS = ['Trip UUID','Created At','Updated At','Revision','Document Schema','Forked From','Rates Fetched At','Rates Source','Rates As Of'] as const`, `export const SS_META_FIRST_ROW = 10` (0-indexed), `export const SS_META_LAST_SCAN_ROW = 40`. In the same file delete the dead constants `SUMMARY_KEYS`, `SS_SCHEMA_ROW`, `SS_TRIP_ID_ROW`, `SS_EXCHANGE_RATE_LABEL_ROW` after `grep -rn "SUMMARY_KEYS\|SS_SCHEMA_ROW\|SS_TRIP_ID_ROW\|SS_EXCHANGE_RATE_LABEL_ROW" src` shows only their definitions; if any other use appears, STOP.
- [x] Create `src/lib/xlsx/metaRows.ts`: `buildMetaRows(snapshot: ExportableSnapshot): Array<[string, string | number]>` returning the nine rows in `META_LABELS` order: uuid, createdAt (`''` when null), updatedAt (`''` when null), revision (number), schemaVersion (number), forkedFrom (`''` when null), then `Rates Fetched At`, `Rates Source`, `Rates As Of` taken from the non-overridden rate with the greatest `fetchedAt` string (empty strings when none). When `snapshot.meta` is absent every meta-derived cell is `''`.
- [x] `src/lib/xlsx/exportWorkbook.ts`: add `meta: snapshot.meta` to the explicit `exportable` object.
- [x] `src/lib/xlsx/singleSheetBuilder.ts`: after the Extra Currencies block, write `buildMetaRows(snapshot)` to rows `SS_META_FIRST_ROW + i`, columns A:B, using `ensureRow`. Row 9 and every other region stay as they are. Update the header comment to list the new rows.
- [x] `src/lib/xlsx/threeSheetBuilder.ts`: in the `summaryAoa` array insert `...buildMetaRows(snapshot).map(([label, value]) => [label, value])` directly after the Extra Currencies spread and before `[]`.
- [x] Update existing tests (only these assertions): `src/lib/xlsx/__tests__/extraCurrencies.test.ts` — in 'round-trips extras through the three-sheet schema before the blank row and exchange rates' replace `expect(blankRow).toBe(extraRow + 1)` by `expect(blankRow).toBe(extraRow + 1 + META_LABELS.length)`; in 'omits empty extras without changing either workbook layout' replace the three summary assertions after `summaryRows[7]?.[0]` with `expect(summaryRows[8]?.[0]).toBe('Trip UUID')`, `expect(summaryRows[8 + META_LABELS.length]!.every((cell) => cell == null || cell === '')).toBe(true)` and `expect(summaryRows[9 + META_LABELS.length]?.[0]).toBe('Exchange Rates')` (import `META_LABELS` from `../constants`). The `XLSX_SCHEMA_VERSION` assertions in `exportWorkbook.test.ts` already import the constant and need no change.
- [x] New tests in a new file `src/lib/xlsx/__tests__/metaRows.test.ts`: 'single-sheet writes the nine labels in A10:B18', 'single-sheet leaves row 9 and cells T:V, X:Y, AA:AE unchanged' (assert `rows[0][23] === 'Cost Links'` style positions as in `stopsLinks.test.ts`), 'three-sheet writes the nine rows before the blank row', 'provenance rows come from the non-overridden rate with the latest fetchedAt', 'a snapshot without meta writes empty cells'.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Both layouts export the nine rows; schema version is 2 | Mandatory | `npx vitest run src/lib/xlsx/__tests__/metaRows.test.ts src/lib/xlsx/__tests__/exportWorkbook.test.ts` | PASS: metadata/export suites. |
| Existing cell positions outside the free areas are unchanged | Mandatory | `npx vitest run src/lib/xlsx/__tests__/stopsLinks.test.ts src/lib/xlsx/__tests__/extraCurrencies.test.ts` | PASS: stops/layout suites; 37 tests across four files. |
| Dead constants removed with zero other uses | Mandatory | `grep -rn "SUMMARY_KEYS\|SS_SCHEMA_ROW\|SS_TRIP_ID_ROW\|SS_EXCHANGE_RATE_LABEL_ROW" src` returns nothing | PASS: rg returned no references to removed constants. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: final-state VITEST_MAX_WORKERS=1 npx vitest run, 152 files, 1591 tests. |

### Scope & Diff Guardrails
- Only the two named existing-test assertion groups in `extraCurrencies.test.ts` may change. No parser or `validate.ts` edit in this phase.

### Phase Record
- **Artifacts created/modified:** XLSX types, constants, metaRows.ts and test, exportWorkbook, singleSheetBuilder, threeSheetBuilder and extraCurrencies test.
- **Decisions/deviations:** Restored existing Trip End Date layout assertion during review.
- **Next-phase context:** Schema v2 metadata export ready; import follows.

## Phase 20: XLSX v2 - import
- **Status:** COMPLETED
- **Objective:** Parse the nine rows, apply D34/D35, build `meta` and rate provenance on import, keep old files importable (new uuid, unknown provenance).
- **Dependencies:** Phase 19 completed.

### Tasks
- [x] `src/lib/xlsx/types.ts`: `RawImport` gains `schemaVersion?: number` and `rawMeta?: Partial<Record<(typeof META_LABELS)[number], string>>` (import the label type from `./constants`).
- [x] `src/lib/xlsx/singleSheetParser.ts`: set `schemaVersion: Number(get(1, 1))` in the returned object; scan `aoa` rows from `SS_META_FIRST_ROW` to `Math.min(SS_META_LAST_SCAN_ROW, aoa.length - 1)`: when `str(r, 0)` equals one of `META_LABELS`, store `rawMeta[label] = str(r, 1)`. Return `rawMeta`. All existing hard-coded reads stay unchanged.
- [x] `src/lib/xlsx/threeSheetParser.ts`: set `schemaVersion: Number(meta['schema'])` and `rawMeta` built from `meta[label]` for each label in `META_LABELS` present in the `meta` map. Existing reads unchanged.
- [x] `src/lib/xlsx/importWorkbook.ts`: after parsing, `const rawSchema = raw.schemaVersion; const schemaVersion = typeof rawSchema === 'number' && Number.isFinite(rawSchema) && rawSchema >= 1 ? rawSchema : 1;` if `schemaVersion > XLSX_SCHEMA_VERSION` push the warning `Workbook schema ${schemaVersion} is newer than supported (${XLSX_SCHEMA_VERSION}); imported best-effort.` and call `reportDataIssues('xlsx-import', [{code: 'xlsx-schema-newer', path: 'schema', action: 'repaired', detail: String(schemaVersion)}])`. Import `XLSX_SCHEMA_VERSION` from `./types`.
- [x] `src/lib/xlsx/validate.ts`: build `meta` before the return: `const now = new Date().toISOString(); const m = raw.rawMeta ?? {};` If `m['Trip UUID']` is a non-empty string: when it does not match `UUID_RE` push the warning `Invalid trip UUID in the file was replaced with a new one.` and use `createTripMeta(now)`; else build `repairTripMeta({ uuid, createdAt: dateOrNull(m['Created At']), updatedAt: dateOrNull(m['Updated At']), revision: Number(m['Revision']), schemaVersion: <Number(m['Document Schema']) when <= TRIP_DOC_SCHEMA_VERSION else TRIP_DOC_SCHEMA_VERSION, with a warning 'Document schema N is newer than supported (2); imported best-effort.' when greater>, forkedFrom: dateOrNull(m['Forked From']) }, now).value`. If no `Trip UUID` cell: `createTripMeta(now)` with no warning. Rate provenance: `fetchedAt = m['Rates Fetched At']` accepted when `isIsoTimestamp`; `source = m['Rates Source']` accepted when equal to 'frankfurter'; `asOf = m['Rates As Of']` accepted when `isValidDateOnly`; apply the accepted keys to every non-overridden rate in `exchangeRates` (add nothing when none accepted). Add `meta` as the last key of the returned snapshot (add it to the explicit return list). Final pass: `migrateTripDocument(result, {now})`; when it returns `ok` use `doc` (cast to `ExportableSnapshot`), otherwise keep `result`.
- [x] Tests: new file `src/lib/xlsx/__tests__/metaRoundTrip.test.ts` with `it.each(['single-sheet','three-sheet'])`: 'round trip keeps uuid createdAt updatedAt revision forkedFrom and rate provenance'; 'an inline v1-layout workbook (built without the nine rows, once with schema 1 and once with no schema cell) imports with a NEW uuid and unknown provenance'; 'an invalid uuid cell gives a new uuid plus a warning'; 'schema 3 imports with a warning'; 'a Document Schema above 2 is set to 2 with a warning'; 'invalid provenance cells are ignored'; 'T:V and X column positions are unchanged' (existing `rows[0][23] === 'Cost Links'` stays green). Update `importWorkbook.test.ts` / `exportWorkbook.test.ts` expectations only per rule E2 (for example `toEqual` on a validated snapshot now includes `meta`: use `expect.objectContaining` or add `meta: expect.any(Object)`).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Round trip preserves identity and provenance in both formats | Mandatory | `npx vitest run src/lib/xlsx/__tests__/metaRoundTrip.test.ts` | PASS: metaRoundTrip suite, 16 tests in both layouts. |
| Old files import with a new uuid and no provenance; newer schema imports best-effort with a warning | Mandatory | The named tests in `metaRoundTrip.test.ts` pass | PASS: legacy and newer schema cases in metaRoundTrip. |
| Existing import and export suites green | Mandatory | `npx vitest run src/lib/xlsx` | PASS: XLSX suites, 7 files, 75 tests. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 153 files, 1607 tests; subsequent tightened layout assertions passed focused suite. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build; existing chunk-size advisory. |

### Scope & Diff Guardrails
- No cell outside the free areas is used (rows 10-40 columns A:B single-sheet; Summary rows before `Exchange Rates` three-sheet). Warnings are English strings in the existing `warnings` array; no locale catalog change.

### Phase Record
- **Artifacts created/modified:** XLSX types, singleSheetParser.ts, threeSheetParser.ts, importWorkbook.ts, validate.ts and metaRoundTrip.test.ts.
- **Decisions/deviations:** None yet
- **Next-phase context:** Workbook v2 import/export complete; cleanup and documentation next.

## Phase 21: Cleanup, documentation and changelog
- **Status:** COMPLETED
- **Objective:** Remove the duplicates named in the design, document the sync contract, pin the scope registry, and add the release note.
- **Dependencies:** Phase 20 completed.

### Tasks
- [x] `src/store/tripRoute.ts`: replace the private `isRecord` (lines 22-24) with `import { isRecord } from '@/lib/isRecord'` (bodies are identical).
- [x] `ImportRateMode`: in `src/components/SaveDataPanel/useImportTrip.ts` delete the local `export type ImportRateMode` (line 9) and add `import type { ImportRateMode } from '@/store/settingsStore'`; in `ImportConfirmDialog.tsx` change the import on line 5 to `import type { ImportRateMode } from '@/store/settingsStore'`. Do not edit `settingsStore.ts`.
- [x] Delete `src/store/safeStorage.ts` if `grep -rn "safeStorage" src` returns only that file itself; if any other file imports it, do not delete it and record the importer in the Phase Record (non-blocking).
- [x] Run `grep -rnE "travel-toolkit-(trip-data|save-slots|settings-data|timezone-data|currency-data|forecast-data|ui-state|consent-data)" src --include=*.ts --include=*.tsx` excluding `*.test.*`. The only hit must be `src/store/persist/keys.ts`. Any other hit: replace it with `storageKey(<id>)`.
- [x] Create `src/store/persist/storeScopes.test.ts`: imports all 8 stores and asserts `getStoreScopes()` equals the D31 table (trip, saveSlots, settings = 'sync'; timezone = `{localTz: 'device-local', trackedZones: 'sync'}`; currency, forecast, disclosure, consent = 'device-local'), plus 'pickByScope separates timezone fields'.
- [x] Create `docs/data-sync-readiness.md` (check every statement against the code before writing) with these sections: sync versus device-local table per store AND per field; trip document shape and the three version numbers (`TRIP_DOC_SCHEMA_VERSION`, `SAVE_SLOT_SCHEMA_VERSION`, `XLSX_SCHEMA_VERSION`) and the envelope versions; identity rules (same trip, fork, tripId as label); bump rules including that undo and redo bump; slot record v2; rate provenance; canonical empty date (null for new fields); deletion shape and `Tombstone`; storage keys, backup keys (`travel-toolkit-backup-v1.6:<key>`) and quarantine keys (`travel-toolkit-quarantine:<key>`) and how to restore from them by hand (copy the `raw` string back into the original key); the hydration gate and the known pre-hydration `getState()` readers (`ExportPopover.tsx` lines 57-60, `SaveDataPanel.tsx` line 750, `currencyStore.ts` initial settings, `getNewTripDefaults` in `tripStore.ts`, `main.tsx`, `i18n.ts`); what a later sync must add (account namespace via `getStorageNamespace`, merge policy, tombstone reads and writes, backup cleanup release).
- [x] `docs/ARCHITECTURE.md`: under "Persistence and Storage" (line ~182) add one bullet pointing to `docs/data-sync-readiness.md` and one sentence stating that all persisted stores go through `createPersistedStore` in `src/store/persist/` with backup and quarantine protection. Change nothing else in that file.
- [x] `CHANGELOG.md` already has an `## [Unreleased]` section (convention: user-facing bullets under `### Changed`). Append these two bullets at the end of the `### Changed` list inside `## [Unreleased]`: `- Saved trips, save slots and settings are now stored in a sync-ready format. Existing data is upgraded automatically after a one-time backup in your browser, and data this version cannot read is set aside instead of being discarded.` and `- A saved trip is now recognised by an internal identity rather than only its trip ID: editing a trip's ID no longer turns it into a different trip, and importing an older workbook whose trip ID matches a saved trip now imports it as a separate trip.` Do not edit any dated release section or the link list.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Duplicate helpers removed; key literals live only in `keys.ts` | Mandatory | The grep commands in the tasks, outputs recorded | PASS: safeStorage references none; non-test storage key literals only in keys.ts. |
| Scope registry pinned for all 8 stores | Mandatory | `npx vitest run src/store/persist/storeScopes.test.ts` | PASS: storeScopes.test.ts, 2 tests. |
| Documentation and changelog written | Mandatory | `docs/data-sync-readiness.md` exists with all listed sections; `git diff -- CHANGELOG.md docs/ARCHITECTURE.md` shows only the described additions | PASS: sync readiness guide and requested changelog/architecture diff reviewed; slot quarantine restore shape corrected after review. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS: npx tsc -b. |
| Test suite passes | Mandatory | `npx vitest run` | PASS: VITEST_MAX_WORKERS=1 npx vitest run, 154 files, 1609 tests; first run had blog timeout. |
| Production build passes | Mandatory | `npm run build` | PASS: npm run build, 18 routes; existing chunk advisory. |

### Scope & Diff Guardrails
- Do not edit `settingsStore.ts`, `index.html`, `src/routeTree.gen.ts`, locale catalogs, `.github/copilot/**` or anything under `docs/plans/`. Only the described lines of `CHANGELOG.md` and `docs/ARCHITECTURE.md` change.

### Phase Record
- **Artifacts created/modified:** tripRoute.ts, useImportTrip.ts, ImportConfirmDialog.tsx, persistedFixtures.ts, storeScopes.test.ts; removed safeStorage.ts; docs/data-sync-readiness.md, docs/ARCHITECTURE.md, CHANGELOG.md.
- **Decisions/deviations:** Corrected manual restore instructions to reflect {slotIndex, slot} quarantine wrappers.
- **Next-phase context:** Ready for final acceptance sweep.

## Phase 22: Final acceptance sweep
- **Status:** COMPLETED
- **Objective:** Prove the whole change end to end with one cross-store test, confirm no todo remains, check the global guardrails, and map each in-scope item to named tests.
- **Dependencies:** Phase 21 completed.

### Tasks
- [x] Create `src/store/syncReadiness.acceptance.test.ts`. With `localStorage.clear()` first, seed all eight V160 fixtures at once with `seedPersisted`, rehydrate every store, and assert: content equality for each store (trip `getSnapshot()` minus `meta` equals `V160_TRIP`; slots `{slots, labels}` carry the same trip data with v2 fields; settings, timezone, currency, forecast, consent, disclosure equal their fixtures where fields are persisted); backup keys exist exactly for the migrated keys (trip, saveSlots, settings) and not for the other five; no `travel-toolkit-quarantine:*` key exists; the working trip uuid equals slot 0's `data.meta.uuid`; then spy `Storage.prototype.setItem`, rehydrate all stores a second time and assert zero calls and identical uuids and slot ids.
- [x] Confirm no `it.todo` remains: `grep -rn "it.todo" src` returns nothing.
- [x] Global guardrail checks against the diff: `git status --short` must show no change to `index.html`, `src/routeTree.gen.ts`, `src/i18n/locales/`, `scripts/`, `.github/`, `docs/plans/site-internationalization/`, and no change under `docs/plans/` other than the untracked `sync-ready-persistence` folder, and no change under `docs/archive/` other than the untracked archived design-source plan. `grep -rnE "travel-toolkit-(trip-data|save-slots|settings-data|timezone-data|currency-data|forecast-data|ui-state|consent-data)" src --include=*.ts --include=*.tsx` excluding tests returns only `src/store/persist/keys.ts`.
- [x] Run `npx tsc -b`, `npx vitest run`, `npm run build`, `npm run i18n:check`.
- [x] In the Phase Record list, for each in-scope item 1-11 of Section 1, the names of the existing tests that cover it (normalizer core: Phase 3 tests; factory: Phase 6-7 tests; field-list constant: `fields.test.ts`; identity metadata and bump: Phase 11-13 tests; slot model v2 and fork: Phase 16-17 tests; sync scope: `storeScopes.test.ts`; rate provenance: Phase 14 tests; migration protection: Phase 7, 12, 15, 16 tests; XLSX v2: Phase 19-20 tests; deletion shape: `meta.test.ts` plus the type presence of `Tombstone`).
- [x] Do not mark the manual-validation row below; it requires user attestation.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| All eight v1.6.0 fixtures load together, migrated keys have backups, no quarantine, second rehydrate writes nothing | Mandatory | `npx vitest run src/store/syncReadiness.acceptance.test.ts` | PASS, independent final run 2026-11-11: 1 test passed; asserts backup keys, no quarantine, uuid linkage and zero writes on repeat hydration. |
| No `it.todo` remains | Mandatory | `rg -n 'it\.todo' src` | PASS, independent final check 2026-11-11: no matches. |
| Global guardrails hold (no change to `index.html`, routeTree, locales, other plans; key literals only in `keys.ts`) | Mandatory | `git status --short -- index.html src/routeTree.gen.ts src/i18n/locales scripts .github docs/plans/site-internationalization`; `git status --short --untracked-files=all -- docs/archive docs/plans`; storage-key `rg` excluding tests | PASS, independent final check 2026-11-11: no forbidden-path changes; only the named sync-readiness plan folder and archived design-source plan are untracked; all eight non-test literals occur only in `src/store/persist/keys.ts`. |
| Every in-scope item maps to named passing tests | Mandatory | Mapping listed in the Phase Record | PASS: scope-to-test mapping recorded in Phase Record. |
| Type-check passes | Mandatory | `npx tsc -b` | PASS, independent final run 2026-11-11: completed with no diagnostics. |
| Test suite passes | Mandatory | `VITEST_MAX_WORKERS=1 npx vitest run` | PASS, independent final run 2026-11-11: 155 files and 1,610 tests passed (402.10s). Existing React `act(...)` warnings and expected `[data]` diagnostics were emitted; no failures. |
| Production build passes | Mandatory | `npm run build` | PASS, independent final run 2026-11-11: TypeScript, Vite build and prerender completed; 18 routes. Existing >500 kB chunk advisory remains. |
| No locale catalog drift | Mandatory | `npm run i18n:check` | PASS, independent final run 2026-11-11: parity for fr-CA, fr-FR, es-ES, es-MX (806 messages). |
| **Manual Validation:** the user loads the real app in a browser that holds real v1.6.0 localStorage data (a trip, save slots and settings), reloads twice, confirms nothing is lost, and opens a second tab to confirm it shows the same trip uuid (DevTools, Application, Local Storage, key `travel-toolkit-trip-data`, field `state.meta.uuid`). Owner: the user. Never pre-marked; completion requires the user's attestation. | Optional | User-performed; unrun until the user reports the result. | NOT RUN: user-owned real v1.6.0 browser validation requires user attestation. |

### Scope & Diff Guardrails
- The sweep adds only `src/store/syncReadiness.acceptance.test.ts`; no source change is expected. Any needed source fix is a defect: STOP and report rather than edit.

### Phase Record
- **Artifacts created/modified:** src/store/syncReadiness.acceptance.test.ts; fixture and test corrections after review. Final validation updated only this plan's completion metadata and Phase 22 evidence.
- **Decisions/deviations:** Independent final review found all 22 phases marked COMPLETED, all planned tasks checked, and no pending mandatory ledger rows. Current diff guardrails pass: no forbidden paths changed; the only plan/archive untracked files are the expected active plan and archived source plan; non-test storage key literals are confined to `src/store/persist/keys.ts`. Independent commands passed: `VITEST_MAX_WORKERS=1 npx vitest run` (155 files, 1,610 tests), `npx tsc -b`, `npm run build` (18 routes; existing large-chunk advisory), `npm run i18n:check` (4 catalogs, 806 messages), and `npx vitest run src/store/syncReadiness.acceptance.test.ts` (1 test). No implementation defect was identified in this final sweep. Optional real-browser migration validation remains NOT RUN and awaits user attestation.
- **In-scope item to test mapping:** 1 normalizer: tripDocument/index, structure, validateFields, migrate, dates tests; 2 factory: persist/createPersistedStore and versionedStorage tests; 3 fields: fields.test.ts; 4 identity and bump: identity, meta, tripMetaBump, tripStore tests; 5 slots/fork: saveSlotStore, slotUndo, characterization tests; 6 scopes: storeScopes.test.ts; 7 settings explicit/theme: settingsStore, theme and characterization tests; 8 provenance: tripStore, validateFields, metaRows and metaRoundTrip tests; 9 migration protection: versionedStorage, backup, quarantine, characterization and syncReadiness acceptance tests; 10 XLSX: metaRows, metaRoundTrip, importWorkbook and exportWorkbook tests; 11 deletion: meta.test.ts and Tombstone type checked by tsc; 12 hydration gate: hydration.test.ts; docs and changelog in Phase 21.
