---
name: sync-ready-persistence
status: SUPERSEDED
superseded_by: docs/plans/sync-ready-persistence/sync-ready-persistence-plan.md
verification_status: NOT_RUN
updated: 2026-11-10
---

> SUPERSEDED on 2026-11-11 by `docs/plans/sync-ready-persistence/sync-ready-persistence-plan.md` (Helm plan for Codex). Archived design source. Do not run or resume this plan.
# Plan: sync-ready-persistence

## Objective and scope
Prepare locally saved data and settings for a later Cloudflare D1 + OAuth sync, without building any of the sync itself.

In scope (brief items 1-11):
- shared normalizer core
- one persisted-store factory for all 8 stores
- one trip field-list constant
- trip identity metadata (uuid, createdAt, updatedAt, revision, schemaVersion, forkedFrom)
- bump rules
- slot model v2
- per-field sync scope
- rate provenance
- migration protection (backup, quarantine, idempotent write-back)
- XLSX v2
- deletion shape (types only)

Out of scope: backend/D1/OAuth/sign-in UI/first-login merge, integer minor units, grouped/sortable slot UI, owner id, cloud consent, repository interface, enforcing MAX_GROUPS/MAX_COST_ENTRIES on load, any user-visible change for valid existing data (three edge-case changes implied by the brief are flagged in Risks Q2/Q3/Q4).

Never commit or push. No phase may implement anything outside this plan.

## Conventions and checks
- Test: `npx vitest run` (never `npm test`, it is watch mode)
- Type-check: `npx tsc -b` (tests are type-checked; strict, noUnusedLocals/Parameters, noUncheckedIndexedAccess)
- Build: `npm run build`
- i18n check: `npm run i18n:check` (this plan adds NO user-facing strings; if a worker believes one is needed, STOP and report)
- Path alias `@` -> `src`. Tests live next to sources (`*.test.ts[x]`) or in `__tests__` where the folder already uses that.
- Every phase ends with `npx tsc -b` and `npx vitest run` green. Phases 5, 6, 8, 11, 12, 13 also run `npm run build`.
- Workers must never weaken a content assertion to make a test pass. When a test breaks only because new fields appear (`meta`, `explicit`, slot `id`, backup keys), update it with `expect.objectContaining` or by adding the new field.
- Literal localStorage keys and the `{state, version}` envelope are frozen. `index.html` is not edited in any phase.
- "STOP" in a step means: make no further edits, report the fact in `result`.

## Design decisions
Each decision carries its reason after the dash.

**D1. Trip metadata shape.** `TripMeta` in `src/store/types.ts` - one object keeps all 13-field lists untouched:
```ts
export const TRIP_DOC_SCHEMA_VERSION = 2
export interface TripMeta {
  uuid: string              // crypto.randomUUID()
  createdAt: string | null  // ISO; null = unknown (legacy)
  updatedAt: string | null  // ISO; null = never edited / unknown
  revision: number          // integer >= 0, local monotonic
  schemaVersion: number     // TRIP_DOC_SCHEMA_VERSION
  forkedFrom: string | null // uuid of source trip
  deletedAt?: string | null // reserved, never written
}
```
`TripSnapshot` gains `meta?: TripMeta` - optional so existing fixtures and old slots still type-check.

**D2. Where metadata lives.** Trip store state gets one key `meta: TripMeta`. It is in `partialize` and `getSnapshot()` but NOT in `TRIP_CONTENT_FIELDS`, so it is not in `HistorySnapshot`, `snapshotOf` or `same()` - undo can never restore old metadata.

**D3. Legacy backfill.** Migrated working trip: `createdAt: null, updatedAt: null, revision: 0`. Migrated slot data: `updatedAt = slot.savedAt` if it is a valid ISO string, else null. Never the migration time - same honesty rule the brief sets for rates.

**D4. New trips.** Initial state, `resetTrip`, and import of a file without uuid get `{uuid: new, createdAt: now, updatedAt: null, revision: 0, forkedFrom: null}` - creation is not an edit.

**D5. Bump rule.** One function `bumpTripMeta(meta, now)` returns `{...meta, revision: meta.revision + 1, updatedAt: now}`. It is called in exactly two kinds of places:
- the history subscriber, in the same branch that does `past.push(...)` - that predicate is exactly "real user edit";
- `undo()` and `redo()`.

Not bumped: hydration, validate repairs, `hydrateExchangeRates`, `loadSnapshot`, `resetTrip`, `markClean*`, fork adoption.

**D6. Undo/redo bump (FLAGGED, Q1).** Undo/redo DO bump revision and updatedAt - they change content, and a cloud copy holding the same revision would otherwise never receive the undone state. The acceptance line "undo ... don't bump updatedAt" is read as "undo does not roll metadata back". The two calls are isolated so reversing the decision is a two-line change plus two tests.

**D7. uuid generation.** `newUuid()` in `src/lib/tripDocument/meta.ts` wraps `crypto.randomUUID()`. All random id generation happens only in migration or explicit actions, never in validate/merge - so reloads are deterministic.

**D8. Same-trip predicate.** `sameTrip(a, b)` in `src/lib/tripDocument/identity.ts` over `TripRef = {tripId: string; uuid?: string}`. If both have a uuid, compare uuids; otherwise fall back to `tripId` equality - production data always has uuids after migration, and the fallback keeps in-memory legacy literals (tests) working.

**D9. Fork rule implementation points.**
- `saveCopyToSlot`: always forks via `forkTripMeta(sourceMeta, now)` = new uuid, `createdAt: now`, `updatedAt: null`, `revision: 0`, `forkedFrom: source uuid`.
- `saveToSlot(slotIndex, snapshot)`: after the existing duplicate-label refusal, if ANOTHER slot holds the same uuid, store a fork in the target slot. If the saved snapshot was the working trip, the working trip adopts the fork's meta through a bridge (`registerWorkingTripBridge({getUuid, adoptMeta})` exported by saveSlotStore, registered by tripStore) - avoids an import cycle and needs no caller changes.
- Load from slot and re-save to the same slot keep the uuid.
- XLSX without uuid gets a new uuid; XLSX with a valid uuid keeps it.

**D10. tripId label.** The 6-digit rule and duplicate-label checks stay label-based. `hasDuplicateSavedTripId` additionally ignores slots holding the SAME uuid - renaming a trip back to the label its own slot carries must not be refused.

**D11. Slot model v2.** `SAVE_SLOT_SCHEMA_VERSION = 2`.
- Persisted record: `{id: string(uuid), slotIndex, schemaVersion: 2, label, savedAt, origin: 'local', sortOrder: number, data: TripSnapshot}`. `SlotOrigin = 'local' | 'cloud'`; only `'local'` is written.
- In-memory `SaveSlot` = persisted record + derived `tripId, tripName, coupleCount, costCount, targetCurrency` + optional `deletedAt?: string | null`. The derived fields are computed by one function `deriveSlotSummary(data)` and stripped by `partialize` - UI keeps reading the same fields, nothing is stored twice.
- `label` stays persisted on the slot and in `labels[]` - the brief does not list it, and its two-source semantics are unknown.
- `sortOrder === array index` for now, reassigned wherever `slotIndex` is reassigned.
- `id` is created when an empty slot is filled, kept when an occupied slot is overwritten, moves with the record on `swapSlots`, discarded on `clearSlot`.
- Readability rule `isReadableSlotSchema(v)`: integer with `1 <= v <= SAVE_SLOT_SCHEMA_VERSION`. v1 slots in memory stay readable (migrate on read); only newer are `unavailable: 'schema'`.

**D12. Slot migration v1 -> v2.** Runs in the storage layer and is written back once:
- adds `id`, `origin`, `sortOrder`;
- runs `migrateTripDocument` on `data`;
- drops the five duplicated summary fields from storage.

**D13. Legacy uuid coordination.** The working trip and the FIRST slot with the same legacy `tripId` must get the same uuid; further slots with that tripId get their own. Implemented with `ctx.peer(storeId)` in both directions: trip migration looks into slots, slot migration looks into the trip - works for either hydration order and is stable after the first write-back.

**D14. Trip-document version and pipeline.** `migrateTripDocument(raw, ctx)` in `src/lib/tripDocument/migrate.ts` is the single migrate-to-latest function, used by the trip store, slots and XLSX.
- v1 (no `meta`) -> v2: strip legacy `theme`, add `meta`.
- `meta.schemaVersion > TRIP_DOC_SCHEMA_VERSION` returns `{kind: 'unsupported'}`.
- Three independent version numbers: `TRIP_DOC_SCHEMA_VERSION` (document, in `meta`), `SAVE_SLOT_SCHEMA_VERSION` (slot record), `XLSX_SCHEMA_VERSION` (file layout).

**D15. Envelope versions stay as today.** trip/settings/timezone/currency/forecast/consent = 0, saveSlots = 1, disclosure = 1. Migration need is detected from the state (`needsMigration(state)`), not the envelope number - v1.6.0 code has no `migrate` for six stores and would discard, then overwrite, any bumped envelope from a stale tab or a rollback.

**D16. Factory API.** In `src/store/persist/`:
```ts
createPersistedStore<S, P extends object>(config: {
  id: StoreId; version: number;
  scope: SyncScope | { [K in keyof P]: SyncScope };
  partialize: (s: S) => P;
  validate: (persisted: unknown, current: S) => Normalized<S>;   // deterministic; becomes persist.merge; issues reported
  needsMigration?: (state: Record<string, unknown>, envelopeVersion: number) => boolean;
  migrate?: (state: Record<string, unknown>, envelopeVersion: number, ctx: MigrationContext) => MigrationResult;
  migrateMissing?: (ctx: MigrationContext) => Record<string, unknown> | null; // key absent
  onHydrated?: (state: S) => void;
}, creator: StateCreator<S, [['zustand/persist', unknown]]>)
```
It returns `create<S>()(persist(creator, {name: storageKey(id), version, partialize, merge, storage: createVersionedStorage(config), onRehydrateStorage}))` - the real zustand hook, so `.persist.rehydrate()/clearStorage()/hasHydrated()` are unchanged.

Supporting types:
- `MigrationContext = {peer(id): Record<string, unknown> | null; now(): string; newUuid(): string}`
- `MigrationResult = {kind: 'ok'; state; issues; quarantine?: {reason: string; raw: unknown}[]} | {kind: 'unsupported'; reason: string}`

**D17. Key ownership.** `STORAGE_KEYS: Record<StoreId, string>` and `storageKey(id)` in `src/store/persist/keys.ts` are the only place key literals live in `src` (besides tests and index.html). Literals are unchanged. A `getStorageNamespace()` stub returns null and is documented as the future account-namespace seam.

**D18. Versioned storage `getItem` flow.** A custom zustand `PersistStorage`; `setItem` writes `JSON.stringify({state, version})`.
1. Read raw. Absent: call `migrateMissing` (write its result if non-null) or return null.
2. JSON parse failure or non-object envelope/state: quarantine the raw string, return null.
3. Envelope version > config.version: quarantine, BLOCK writes to that key for the session, return null.
4. `needsMigration` true or envelope version lower: `backupOnce`, then `migrate`.
   - `unsupported`: quarantine + block writes + null.
   - `ok`: quarantine listed items, then compare-and-swap write-back - re-read raw; if it changed since step 1, restart (max 2 retries); else write.
5. Remember the effective state in a session cache that `ctx.peer` reads.
6. Otherwise return the parsed value as is, with no write.

**D19. Safe write semantics.** All access goes through try/catch helpers returning booleans.
- A failed write-back leaves the old value untouched on disk; the session continues on the in-memory migrated value and a `write-failed` issue is reported. Later normal persist writes are still attempted.
- If a backup or quarantine write fails, the live key is NOT rewritten by the migration, and for quarantine failures writes to that key are blocked for the session - never destroy the only copy.

**D20. Backup.** Key `travel-toolkit-backup-v1.6:<originalKey>`, value `{"backedUpAt": ISO, "raw": "<original string>"}`. Written once, immediately before the first migration write of that key; never overwritten; no automatic cleanup in this change - removal is a later release.

**D21. Quarantine.** Key `travel-toolkit-quarantine:<originalKey>`, value `{"entries": [{"at": ISO, "reason": string, "raw": unknown}]}`. Append-only, deduped by `JSON.stringify(raw)`, no cap. Used for:
- unparseable or newer whole keys;
- invalid slots (today dropped);
- slots beyond `MAX_SAVE_SLOTS`.

Slots with a NEWER `schemaVersion` are kept verbatim in place - visible as "unavailable: schema", user can still clear them.

**D22. Hydrated gate.** `src/store/persist/hydration.ts` exports `registerHydration(store)`, `areStoresHydrated()`, `whenStoresHydrated(): Promise<void>`. `main.tsx` awaits `whenStoresHydrated()` before `activateLanguage(...)` and render. Storage stays synchronous, so this resolves in a microtask - ordering is explicit, and an async storage later only swaps the adapter.

**D23. Normalizer layout.** `src/lib/tripDocument/` (imports no store modules):
- `fields.ts`: `TRIP_CONTENT_FIELDS`, `TripContent`, `pickTripContent`
- `issues.ts`: `DataIssue {code, path, action, detail?}`, `Normalized<T> = {value: T; issues: DataIssue[]}`
- `dates.ts`: `normalizeTripDates` plus nullable-date helpers
- `structure.ts`: `normalizeTripStructure` - dates, stops, cost links, extra currencies, built on the existing `tripRoute`/`normalizeExtraCurrencies` functions
- `validateFields.ts`: `validateTripFields`, `normalizeExchangeRates`, `hasRequiredTripShape`
- `index.ts`: `normalizeTripDocument(raw, fallback) = validateTripFields + normalizeTripStructure`

Full validation runs only at load boundaries (store merge, slot hydration, `loadSnapshot`, XLSX). `sanitizeSnapshot` uses only the structure functions and keeps its key-order choreography - it runs on every equality check.

**D24. Field validation rules.** Repair or drop plus report; never truncate to limits.
- couples: drop non-records or missing string `id`; `name` non-string -> `''`; `colorIndex`/`iconIndex` not an integer 1..10 -> 1; `sortOrder` non-finite -> index.
- nonPayingTravellers: drop non-records or missing string `id`; `label`/`coupleId` non-string -> `''`.
- costs: drop non-records or missing string `id`; `name` non-string -> `''`; `currency` non-string or empty -> document targetCurrency; `value` numeric string -> Number, other non-finite -> 0; `markupOverride` not a finite number -> null; `splitType` not in the set -> `'shared'`; `assignedCoupleIds` -> string-filtered array or `[]`; `sortOrder` non-finite -> index; `type` not string/null -> removed.
- exchangeRates: drop non-records, empty or non-string `currency`, `rateToUSD` not finite > 0; `isOverridden` coerced to `=== true`; duplicate currency keeps first; no uppercasing.
- scalars: `tripId` number -> String, other non-string -> `generateTripId()`; `tripName` non-string -> `''`; `globalMarkup` non-finite -> fallback; `region` not in `REGION_LIST` -> fallback; `targetCurrency` non-string or empty -> fallback.
- Missing fields take the caller's fallback (current state), as today. Unknown keys are dropped except `meta`.

**D25. Reporting channel.** `src/lib/dataIssues.ts`: `reportDataIssues(source, issues)` does `console.warn('[data]', source, issue)` once per `(source, code, path)` per session and appends to an in-memory log (cap 200) readable via `getDataIssueLog()`; `clearDataIssueLog()` for tests. Toast-free, needs no i18n, testable, and a future UI can read it. `sanitizeSnapshot` never reports - it would spam.

**D26. Canonical empty date.** `null` for all NEW fields and the future sync shape (`createdAt`, `updatedAt`, `deletedAt`, rate `fetchedAt`/`asOf`). Existing persisted fields keep `''` (trip dates) and absent keys (stop/cost dates). Bridged by `dateOrNull(v)` and `dateFromNull(v)` in `dates.ts` - D1 wants NULL and no persisted shape changes.

**D27. Slot equality.** `snapshotsEqual` compares a comparison projection: `sanitizeSnapshot` output with `meta` removed and with `fetchedAt`/`asOf`/`source` removed from each rate. Otherwise undo back to the saved state, or a rate refetch, would show "unsaved changes". `sanitizeSnapshot` itself keeps `meta` (re-added last, after `stops`).

**D28. Settings explicit-set.** Persisted `explicit: Partial<Record<SettingsField, true>>` next to the 10 values (values stay persisted - index.html and old code read them).
- Every public setter marks its field.
- Migration of existing data marks a field explicit when its stored value differs from the static default (language: differs from `browserLanguage()`); a legacy trip theme counts as explicit.
- New non-marking `applyResolvedLanguage(language)` is used by i18n for startup and fallback writes.
- The `onRehydrateStorage` theme write-back is removed.
- Static theme default is `'light'`.

**D29. Legacy theme fold.** Settings `migrate`/`migrateMissing` read the legacy theme via `ctx.peer('trip')`. Trip `migrate` calls `adoptLegacyTheme(theme)` (exported by settingsStore; no-op if a theme is already explicit) before stripping `theme`. No direct `window.localStorage` remains in settingsStore; works for either rehydrate order.

**D30. Timezone split.** Logical, not physical: same key and envelope `{localTz, trackedZones}`; factory scope map `{localTz: 'device-local', trackedZones: 'sync'}`; selectors `selectSyncedTimezone`/`selectDeviceTimezone`; validation of both fields - the brief requires the envelope to stay readable, and the sync layer only needs to pick fields by scope. `TrackedZone` gains optional `deletedAt?: string | null` (never written).

**D31. Sync scope registry.** `STORE_SCOPES` in `src/store/persist/scopes.ts` is built from each store's config, with `pickByScope(id, state, scope)`.
- SYNC: trip, saveSlots, settings (all fields incl. `explicit`), timezone.trackedZones.
- DEVICE-LOCAL: consent, disclosure, forecast, currency, timezone.localTz.

The human-readable table lives in `docs/data-sync-readiness.md`; a unit test pins the registry.

**D32. Rate provenance.** `ExchangeRate` gains optional `fetchedAt?: string | null`, `asOf?: string | null` (API date), `source?: RateSource | null` with `RateSource = 'frankfurter'`. Absent means unknown; no physical backfill - keeps old slots byte-identical. Written only by `hydrateExchangeRates` on non-overridden rates; overrides are untouched. New signature:
```ts
hydrateExchangeRates(refresh: { rates: Record<string, number>; fetchedAt: string; updatedAt: string; source?: RateSource })
```
`CostSummary` passes `tripRatesQuery.data` whole; `fetchCurrencySnapshot` is unchanged; `source` defaults to `'frankfurter'`, `asOf = updatedAt || null`.

**D33. XLSX v2.** `XLSX_SCHEMA_VERSION = 2`. New label/value rows:
`Trip UUID`, `Created At`, `Updated At`, `Revision`, `Document Schema`, `Forked From`, `Rates Fetched At`, `Rates Source`, `Rates As Of`.
- Single-sheet: fixed rows 10-18 (0-indexed) in cols A:B; row 9 stays the optional Extra Currencies row and is left empty when unused. The parser finds them by LABEL scanning col A rows 10-40.
- Three-sheet: after the date / Extra Currencies rows, before the blank row and `Exchange Rates`.
- Global rate provenance on export = values of the non-overridden rate with the latest `fetchedAt`; on import it is applied to all non-overridden rates.
- No per-rate columns.

**D34. XLSX schema cell.** Missing or non-numeric = 1 (legacy); 1 or 2 = normal; greater than 2 = best-effort import plus a warning and an issue report - the layout is additive, and refusing would need new translated strings (flagged Q5).

**D35. XLSX stays the stricter wrapper.** `validate.ts` keeps id regeneration, clamps, limits and warnings; it reuses core `normalizeTripDates` and `normalizeExchangeRates`, then runs `migrateTripDocument` and `normalizeTripStructure` as a final pass. Final-pass issues go to `reportDataIssues('xlsx-import')`, not to the `warnings` array - keeps the warnings contract.

**D36. Import guard.** `importedTripGuard` stores `guardedUuid`. After import the guard is set only when a slot holds the same uuid (flagged Q3).

**D37. Deletion shape.** Types only: `deletedAt?: string | null` on `TripMeta`, `SaveSlot`, `TrackedZone`, plus a documented `Tombstone = {kind: 'trip' | 'slot' | 'zone'; id: string; deletedAt: string}` type in `src/lib/tripDocument/meta.ts`. Nothing reads or writes it.

**D38. Rehydrate guard.** Trip store sets a module flag `hydrating` around persist hydration; the history subscriber returns early while it is set - guarantees `persist.rehydrate()` can never record history or bump metadata.

## Phases

### Phase 1: Fixtures and characterization tests
- status: PENDING
- depends_on: []
- model: sonnet
- review: batch-1
- goal: Freeze v1.6.0 behavior before any change; create the fixtures all later phases reuse.
- files:
  - `src/test/fixtures/persisted/v160.ts` (new)
  - `src/test/fixtures/persisted/legacy.ts` (new)
  - `src/test/fixtures/persisted/corrupt.ts` (new)
  - `src/test/persistHelpers.ts` (new)
  - `src/store/persistedData.characterization.test.ts` (new)
  - `src/store/forecastStore.test.ts` (new)
- steps:
  1. Confirm `package.json` version is 1.6.0; if not, record the actual version in `result` and continue.
  2. `persistHelpers.ts`: `seedPersisted(key, state, version)` writes `JSON.stringify({state, version})`; `readPersisted(key)` parses it.
  3. `v160.ts`: one exported literal per store key (all 8), in the exact shape current code persists (read each store's `partialize`/state to get it right). The trip must have:
     - 2 couples, 1 non-paying traveller;
     - 3 costs (shared, subset, individual; one with a stop location, one with a leg location, one with a date);
     - 2 stops with dates, 2 extra currencies, trip dates;
     - 3 rates, one overridden.

     Slots: slot 0 has the same `tripId` as the working trip but different content; slot 1 is a different trip; slot 2 is null; plus `labels`, envelope version 1. Settings all non-default. Timezone with 2 zones. Consent accepted. Disclosure with one id open.
  4. `legacy.ts`:
     - trip with `theme`, without `stops`/`extraCurrencies`/trip dates;
     - slots without `labels` and without `schemaVersion`;
     - slot data containing `theme`;
     - settings with only `language`;
     - settings absent plus trip theme `'dark'`.
  5. `corrupt.ts`:
     - trip with `couples: 'x'`;
     - trip with `exchangeRates: [{currency: 5, rateToUSD: 'a'}, null]`;
     - trip with `costs: [null, 7, {id: 'c1', value: '12', assignedCoupleIds: 'x'}]`;
     - slots where slot 0 has `schemaVersion: 99`, slot 1 lacks `data`, and a 4th slot exists;
     - the string `'{broken'` for every key;
     - envelope `{state: {...}, version: 99}` for trip.
  6. Characterization test: for each v160 fixture, seed, `await store.persist.rehydrate()`, assert state deep-equals the fixture and (trip) `getSnapshot()` deep-equals the fixture state; assert `getTripSaveStatus` for the working trip reports unsaved-changes at slot 0. Same for the legacy shapes, asserting current outcomes.
  7. For each corrupt fixture write a real test of the DESIRED outcome (no throw; nothing lost). If it fails on current code, convert it to `it.todo` with the same title and list the titles in `result` - later phases turn them on.
  8. `forecastStore.test.ts`: default, setter, persistence round-trip, invalid stored value (todo if it fails today).
  9. Reset every store touched in `afterEach`, following the existing test pattern in the brief.
- acceptance: New tests green; no `src` non-test file changed; `result` lists the todo titles.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 2: Normalizer core, field list, issue channel
- status: PENDING
- depends_on: [1]
- model: sonnet
- review: batch-1
- goal: Pure modules for D23-D26 with tests; nothing wired yet.
- files:
  - `src/lib/isRecord.ts` (new)
  - `src/lib/dataIssues.ts` (new)
  - `src/lib/tripDocument/fields.ts` (new)
  - `src/lib/tripDocument/issues.ts` (new)
  - `src/lib/tripDocument/dates.ts` (new)
  - `src/lib/tripDocument/structure.ts` (new)
  - `src/lib/tripDocument/validateFields.ts` (new)
  - `src/lib/tripDocument/index.ts` (new)
  - `src/lib/tripDocument/__tests__/*.test.ts` (new)
  - `src/lib/dataIssues.test.ts` (new)
- steps:
  1. First check that `src/store/tripRoute.ts` and `src/store/types.ts` import no store module (zustand stores, toastStore, i18n). If they do, STOP.
  2. `fields.ts`: `TRIP_CONTENT_FIELDS` as an `as const` tuple in the exact order of the current `partialize` list (tripId, tripName, globalMarkup, couples, nonPayingTravellers, costs, stops, extraCurrencies, exchangeRates, region, targetCurrency, tripStartDate, tripEndDate - verify against tripStore.ts L720-734 and use that order). Also `TripContentField`, `TripContent` (all 13 required, types taken from the store's state types), `pickTripContent(source)`.
  3. `issues.ts` and `dataIssues.ts` per D23/D25. `IssueAction = 'repaired' | 'dropped' | 'defaulted' | 'quarantined' | 'kept-unreadable' | 'write-failed' | 'blocked'`.
  4. `dates.ts`: `normalizeTripDates(start: unknown, end: unknown): Normalized<{tripStartDate: string; tripEndDate: string}>` with exactly the rule of tripStore.ts:31-36 (copy the logic and the same `@/lib/dateOnly` validator); `dateOrNull`, `dateFromNull`.
  5. `structure.ts`: `normalizeTripStructure(input, fallbackCosts = [])` returns `Normalized<{tripStartDate, tripEndDate, stops, extraCurrencies, costs}>` using `normalizeStops`, `normalizeExtraCurrencies`, `normalizeCostLinks`. Emit one coarse issue per field only when the input was defined and `JSON.stringify` differs from the output.
  6. `validateFields.ts` per D24:
     - `validateTripFields(raw: Record<string, unknown>, fallback: TripContent): Normalized<TripContent>` - output keys follow raw key order, then missing fields from fallback; `meta` is passed through untouched if present.
     - `normalizeExchangeRates(raw: unknown): Normalized<ExchangeRate[]>` - preserves extra keys on kept entries.
     - `hasRequiredTripShape(raw: unknown): boolean` - the same required-field checks `normalizePersistedSlot` applies today (copy them).
  7. `index.ts`: `normalizeTripDocument(raw: unknown, fallback: TripContent): Normalized<TripContent & {meta?: unknown}>`; a non-record raw returns the fallback plus one issue.
  8. Tests: valid v160 trip passes through with zero issues and deep-equal content; every D24 rule; idempotence (`normalize(normalize(x)) == normalize(x)`); no truncation at 101 couples / 1001 costs; issue dedupe and log cap.
- acceptance: New modules fully unit-tested; no existing file modified.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 3: Wire the core into store load, loadSnapshot, slots and XLSX
- status: PENDING
- depends_on: [2]
- model: sonnet
- review: own
- review_reason: Changes the load path of live user data in three places.
- goal: Brief items 1 and 3: one core used by store merge, `loadSnapshot`, `sanitizeSnapshot`/slot hydration and XLSX; hand-written field lists derived from the constant.
- files:
  - `src/store/tripStore.ts`
  - `src/store/types.ts`
  - `src/store/saveSlotStore.ts`
  - `src/lib/xlsx/validate.ts`
  - `src/store/tripStore.test.ts`
  - `src/store/saveSlotStore.test.ts`
  - `src/store/persistedData.characterization.test.ts`
  - `src/lib/xlsx/__tests__/importWorkbook.test.ts` (only if an assertion needs adjusting)
- steps:
  1. tripStore: delete the private `normalizeTripDates`; import from the core.
  2. Replace hand lists:
     - `HistorySnapshot = Pick<TripStore, TripContentField>`;
     - `snapshotOf`, `getSnapshot`, `partialize` use `pickTripContent`;
     - `resetTrip`/initial state keep their value expressions, with a compile-time check that the initial content object satisfies `TripContent`.
  3. `same()`: keep each field's existing comparison semantics exactly. If every field except `exchangeRates` uses one identical comparison, loop over `TRIP_CONTENT_FIELDS`; otherwise leave it hand-written and add a compile-time exhaustiveness check against `TripContentField`.
  4. types.ts: add a type-level assertion that the keys of `TripSnapshot` equal `TripContentField` (Phase 7 widens it to allow `meta`).
  5. `merge`: `const {value, issues} = normalizeTripDocument(persistedWithoutTheme, pickTripContent(currentState))`; `reportDataIssues('trip-store', issues)`; return `{...currentState, ...value}`. A non-record persisted value returns `currentState`.
  6. `loadSnapshot`: same call with source `'load-snapshot'`; `set` only the 13 content fields plus the existing extra keys (`dateDraftError`, `tripIdentityRevision`, `isDirty`) - this stops unknown snapshot keys leaking into state. All history handling stays unchanged.
  7. saveSlotStore `sanitizeSnapshot`: replace the inline date logic with core `normalizeTripDates`; keep every delete/re-add step and the resulting key order byte-identical. Add a test that `JSON.stringify(sanitizeSnapshot(x))` for the v160 slot data equals a string captured BEFORE the change (capture it first, hard-code it in the test).
  8. `normalizePersistedSlot`: replace the inline required checks with `hasRequiredTripShape`; when it passes, run `validateTripFields` on the data (fallback = the data's own valid values, with `'Europe'`/`'USD'`/`0` only where the type requires one) and report with source `'save-slots'`. Drop behavior is unchanged in this phase.
  9. validate.ts: trip-date pair rule via core `normalizeTripDates` (keep `validateDate` strictness before it); `validateExchangeRates` uppercases currency, then delegates to `normalizeExchangeRates`; after building the 13-field result run `normalizeTripStructure` as a final pass and send its issues to `reportDataIssues('xlsx-import')` only.
  10. Turn on the Phase 1 todo tests for wrong-typed couples/exchangeRates/costs in the trip key and assert that issues were logged.
- acceptance: All existing tests green without weakening; characterization tests unchanged and green; corrupt trip fixtures load without throwing and produce log entries; `sanitizeSnapshot` JSON pinned.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 4: Persisted-store factory foundation
- status: PENDING
- depends_on: [2]
- model: sonnet
- review: batch-2
- goal: Build D16-D22 as new modules with tests; no store converted yet.
- files:
  - `src/store/persist/keys.ts` (new)
  - `src/store/persist/rawStorage.ts` (new)
  - `src/store/persist/backup.ts` (new)
  - `src/store/persist/quarantine.ts` (new)
  - `src/store/persist/versionedStorage.ts` (new)
  - `src/store/persist/hydration.ts` (new)
  - `src/store/persist/scopes.ts` (new)
  - `src/store/persist/createPersistedStore.ts` (new)
  - `src/store/persist/index.ts` (new)
  - `src/store/persist/__tests__/*.test.ts` (new)
  - `src/store/safeStorage.ts` (re-implement on top of `rawStorage`, keep its export)
- steps:
  1. `keys.ts`: `StoreId = 'trip' | 'saveSlots' | 'settings' | 'timezone' | 'currency' | 'forecast' | 'disclosure' | 'consent'`; `STORAGE_KEYS` with the 8 literals from the brief; `storageKey(id)`; `backupKey(key)` and `quarantineKey(key)` per D20/D21; `getStorageNamespace(): string | null` returning null.
  2. `rawStorage.ts`: `rawGet(key): string | null`, `rawSet(key, value): boolean`, `rawRemove(key): boolean` - try/catch, `console.error` on failure. `safeStorage.ts` becomes a `StateStorage` built on these.
  3. `backup.ts`: `backupOnce(key, raw): boolean` (true if a backup already exists or was written). `quarantine.ts`: `quarantine(key, reason, raw): boolean` with dedupe.
  4. `versionedStorage.ts`: implement D18/D19 exactly. Also provide:
     - a session cache `effectiveState: Map<key, Record<string, unknown>>`, updated on getItem and setItem;
     - `readPeerState(id)` - cache first, else parse raw `.state`, else null;
     - `blockedKeys: Set`;
     - `setItem` no-op plus one `blocked` issue for blocked keys;
     - `removeItem` clears cache and block.

     Source name for issues: `storage:<id>`.
  5. `hydration.ts` per D22, using `store.persist.hasHydrated()` and `onFinishHydration`.
  6. `scopes.ts`: registry filled by the factory; `getStoreScopes()`, `pickByScope`.
  7. `createPersistedStore.ts` per D16: `merge` calls `config.validate`, reports issues with source `store:<id>`, returns `value`; `onRehydrateStorage` calls `config.onHydrated` when there is no error and logs when there is one.
  8. Tests with a throwaway store id (the test may temporarily add an entry via a test-only `__registerTestKey` export). Cover:
     - valid data passes with zero writes;
     - needsMigration -> backup written once, migrated value written once, second `rehydrate()` writes nothing;
     - compare-and-swap restart when the raw value changes between read and write;
     - newer envelope -> quarantined, writes blocked, raw untouched;
     - unparseable -> quarantined, defaults;
     - `rawSet` throwing (mock `Storage.prototype.setItem`) -> no throw, old raw intact, issue logged;
     - `clearStorage()` works;
     - hydration gate resolves.
- acceptance: Factory fully tested in isolation; existing stores untouched; `safeStorage` behavior unchanged for settings/disclosure tests.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 5: Convert currency, forecast, consent, disclosure; explicit hydrated gate
- status: PENDING
- depends_on: [4]
- model: sonnet
- review: batch-2
- goal: Four device-local stores on the factory; `main.tsx` uses the gate.
- files:
  - `src/store/currencyStore.ts`
  - `src/store/forecastStore.ts`
  - `src/store/consentStore.ts`
  - `src/store/disclosureStore.ts`
  - `src/main.tsx`
  - their test files
  - `src/store/forecastStore.test.ts`
- steps:
  1. Each store: replace `create(persist(...))` with `createPersistedStore({id, version, scope: 'device-local', partialize, validate}, creator)`. Versions: currency 0, forecast 0, consent 0, disclosure 1. Remove key literals.
  2. `partialize` lists exactly the data fields persisted today (currency: region, amount, baseCurrency, targetCurrency; forecast: dailyBreakdownView; consent: consentChoice, analyticsConsent; disclosure: `{open}` as today).
  3. `validate` (invalid field -> current value, reported):
     - currency: `region` in `REGION_LIST`, `amount` string, both currencies match `/^[A-Z]{3}$/`;
     - forecast: one of the two view values;
     - consent: `consentChoice` in its set, `analyticsConsent` boolean;
     - disclosure: move the existing merge allowlist logic in unchanged.
  4. main.tsx: `void whenStoresHydrated().then(() => { ...existing languageReady / timeout / render code unchanged... })`.
  5. Turn on the Phase 1 todo tests for these four stores; add an invalid-value test per store.
- acceptance: Same keys and envelopes (existing literal-key tests green); corrupt values no longer crash and are logged; app boots (`npm run build`).
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 6: Settings explicit-set, legacy theme fold, timezone split
- status: PENDING
- depends_on: [5]
- model: sonnet
- review: own
- review_reason: Migrates persisted settings and changes startup write-back behavior.
- goal: Brief item 7 and the settings/timezone part of item 2.
- files:
  - `src/store/settingsStore.ts`
  - `src/store/timezoneStore.ts`
  - `src/i18n.ts`
  - `src/main.tsx`
  - `src/store/tripStore.ts` (L39 call only, if its signature changes)
  - `src/store/settingsStore.test.ts`
  - `src/store/timezoneStore.test.ts`
  - theme test file(s)
  - any test asserting the raw settings JSON
- steps:
  1. Settings on the factory (id `settings`, version 0, scope `'sync'`). `partialize` = the 10 fields + `explicit`. `validate` = the existing per-field guards moved in unchanged, plus `explicit` sanitized to known field names with value `true`.
  2. State adds `explicit` (default `{}`); every existing setter also sets `explicit[field] = true`; add `applyResolvedLanguage(language)`, which sets `language` only if different and does not mark it.
  3. Static default `themePreference: 'light'`. Delete `readStoredState`, `readStoredThemePreference`, `readLegacyTripTheme`, and the local key consts.
  4. `needsMigration(state)`: `explicit` is not a record, OR `themePreference` is invalid.
  5. `migrate`:
     - if `themePreference` is invalid, take `ctx.peer('trip')?.theme` when it is `'light' | 'dark'` and mark it explicit;
     - build `explicit` per D28 when missing.
  6. `migrateMissing`: if `ctx.peer('trip')?.theme` is valid, return `{themePreference: theme, explicit: {themePreference: true}}`, else null.
  7. Remove the `onRehydrateStorage` theme write.
  8. Re-implement `migrateLegacyThemePreferenceBeforeTripCleanup()` as: read `readPeerState('trip')?.theme`; if valid and `!explicit.themePreference`, call `setThemePreference`. Keep its name and the tripStore call (Phase 8 replaces it).
  9. i18n.ts: `activateLanguage(language, source: 'user' | 'startup' = 'user')`. On success: `'user'` -> `setLanguage`, `'startup'` -> `applyResolvedLanguage`. Every fallback-to-`'en'` write -> `applyResolvedLanguage`. main.tsx passes `'startup'`. Leave other call sites untouched.
  10. Timezone on the factory (version 0, scope `{localTz: 'device-local', trackedZones: 'sync'}`). `partialize` `{localTz, trackedZones}`. `validate`:
      - `localTz` must be a non-empty string, else current;
      - `trackedZones` must be an array, else current;
      - keep items that are records with string `id`/`tz`, repairing `label` (string), `order` (finite, else index), `displayMode`/`detailLevel` (in set, else `'digital'`/`'compact'`), and the three booleans (else false);
      - drop the others and report.
  11. Export `selectSyncedTimezone` and `selectDeviceTimezone`. Add `deletedAt?: string | null` to `TrackedZone`.
  12. Tests:
      - loading defaults writes nothing to the settings key;
      - startup language activation does not mark `language` explicit;
      - a setter marks its field;
      - v160 settings fixture migrates once with a backup key present, and a second rehydrate does not write;
      - legacy trip theme adopted in both orders (settings key absent; settings present without a theme);
      - `'{broken'` -> defaults plus quarantine entry;
      - timezone junk repaired.
  13. Confirm `theme.test.tsx` (index.html script) is still green and untouched.
- acceptance: No direct `window.localStorage` in settingsStore; defaults are never written back as explicit; persisted settings keep all 10 values; timezone envelope unchanged.
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 7: Trip identity and document migration modules (pure)
- status: PENDING
- depends_on: [3]
- model: sonnet
- review: batch-3
- goal: Types and pure functions for D1, D3, D4, D8, D14, D37.
- files:
  - `src/store/types.ts`
  - `src/lib/tripDocument/meta.ts` (new)
  - `src/lib/tripDocument/identity.ts` (new)
  - `src/lib/tripDocument/migrate.ts` (new)
  - `src/lib/tripDocument/index.ts`
  - `src/lib/tripDocument/__tests__/meta.test.ts` (new)
  - `src/lib/tripDocument/__tests__/identity.test.ts` (new)
  - `src/lib/tripDocument/__tests__/migrate.test.ts` (new)
- steps:
  1. types.ts: add `TRIP_DOC_SCHEMA_VERSION`, `TripMeta`, `meta?: TripMeta` on `TripSnapshot`; widen the Phase 3 key assertion to `TripContentField | 'meta'`.
  2. `meta.ts`:
     - `UUID_RE`, `newUuid()`, `isValidTripMeta(x): x is TripMeta`;
     - `createTripMeta(now)` per D4, `legacyTripMeta({uuid, updatedAt})` per D3, `forkTripMeta(source, now)` per D9, `bumpTripMeta(meta, now)` per D5;
     - `repairTripMeta(raw, now): Normalized<TripMeta>` - per-field repair: invalid uuid -> new; invalid timestamps -> null; revision not an integer >= 0 -> 0; forkedFrom invalid -> null; schemaVersion missing -> current;
     - `ensureTripMeta(snapshot, now): TripSnapshot & {meta: TripMeta}`;
     - `Tombstone` type.
  3. `identity.ts`: `TripRef`, `refOfSnapshot(s)`, `refOfSlot(slot)` (uses `slot.data.meta?.uuid` and `slot.tripId ?? slot.data.tripId`), `sameTrip(a, b)` per D8.
  4. `migrate.ts`: `migrateTripDocument(raw: unknown, ctx: {peerUuid?: (tripId: string) => string | undefined; fallbackUpdatedAt?: string | null; now: string}): {kind: 'ok'; doc: Record<string, unknown>; changed: boolean; issues: DataIssue[]} | {kind: 'unsupported'; schemaVersion: number} | {kind: 'invalid'}`.
     - Non-record -> `invalid`.
     - Removes `theme`.
     - No `meta` -> `legacyTripMeta` with `peerUuid?.(String(raw.tripId)) ?? newUuid()`.
     - `meta.schemaVersion > current` -> `unsupported`.
     - Otherwise `repairTripMeta`.
     - `changed` is false when nothing was altered (same reference returned).
     - Content is NOT validated here.
  5. Tests: idempotence (second call `changed: false`, same uuid), peer adoption, unsupported, legacy backfill never uses `now` for timestamps, `sameTrip` matrix.
- acceptance: Pure, tested; no runtime behavior change.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 8: Trip store on the factory with metadata and migration write-back
- status: PENDING
- depends_on: [6, 7]
- model: sonnet
- review: own
- review_reason: First migration and write-back of the live trip key.
- goal: Trip store uses the factory; `meta` exists, persists, survives reload and a second tab; legacy theme handed over; metadata stays outside history.
- files:
  - `src/store/tripStore.ts`
  - `src/store/settingsStore.ts`
  - `src/store/saveSlotStore.ts`
  - `src/components/**/useTripSaveStatus.ts` (path from Digest B)
  - `src/store/tripStore.test.ts`
  - `src/store/tripStops.test.ts`
  - `src/store/tripExtraCurrencies.test.ts`
  - `src/store/persistedData.characterization.test.ts`
  - `useTripSaveStatus.test.ts`
  - `src/store/saveSlotStore.test.ts`
- steps:
  1. State: add `meta: TripMeta`; initial = `createTripMeta(new Date().toISOString())`.
  2. Factory config: id `trip`, version 0, scope `'sync'`, `partialize = {...pickTripContent(s), meta: s.meta}`, `onHydrated: s => s.markClean()`.
  3. `needsMigration(state)`: `'theme' in state || !isValidTripMeta(state.meta) || state.meta.schemaVersion < TRIP_DOC_SCHEMA_VERSION`.
  4. `migrate`:
     - if `state.theme` is `'light' | 'dark'`, call `adoptLegacyTheme(theme)`;
     - call `migrateTripDocument(state, {peerUuid, now: ctx.now()})`, where `peerUuid(tripId)` scans `ctx.peer('saveSlots')?.slots` for the first record whose `data.tripId === tripId` and whose `data.meta.uuid` matches `UUID_RE`;
     - `unsupported` -> `{kind: 'unsupported'}`;
     - `invalid` -> `{kind: 'ok', state: {}, issues, quarantine: [{reason: 'invalid-trip', raw: state}]}`.
  5. settingsStore: export `adoptLegacyTheme(theme)` (the body of the Phase 6 function, with the value passed in); delete `migrateLegacyThemePreferenceBeforeTripCleanup` and its L39 call.
  6. `validate` (merge): the Phase 3 logic, plus `meta = isValidTripMeta(persisted.meta) ? persisted.meta : current.meta` (issue if invalid).
  7. `getSnapshot` returns content + `meta`. `loadSnapshot` sets `meta: ensureTripMeta(snapshot, now).meta` in the same `set` (no bump). `resetTrip` sets a new `createTripMeta(now)`. Add action `adoptMeta(meta)` that sets only `meta`.
  8. Rehydrate guard D38: declare `let hydrating = false` above store creation; set true at the start of the storage read and false in `onHydrated`/the error path (implement via config hooks in the store file; if the factory needs a small `onBeforeHydrate` hook, add it to `createPersistedStore` with a test); the subscriber returns early when `hydrating`.
  9. saveSlotStore: `sanitizeSnapshot` deletes `meta` and re-adds it LAST (after `stops`) when present; `snapshotsEqual` compares with `meta` removed (D27, meta part).
  10. useTripSaveStatus: add `meta` to the selected field list.
  11. Tests:
      - v160 trip fixture migrates once - `readPersisted` shows `meta`, backup key exists, content deep-equal;
      - two further `rehydrate()` calls keep the same uuid and perform no write (spy on `Storage.prototype.setItem`);
      - second-tab simulation: after migration, re-seed nothing and rehydrate -> same uuid;
      - a storage value rewritten by "old code" (meta removed) re-migrates;
      - envelope/meta schema 99 -> key untouched, quarantine entry, later `setState` does not overwrite the key;
      - write failure -> state loaded, old raw intact;
      - `meta` absent from undo (`undo()` after an edit leaves the uuid unchanged);
      - `rehydrate()` does not change `canUndo`;
      - legacy theme: trip rehydrated first, then settings -> theme adopted.
  12. Update existing tests that assert the raw trip JSON or `getSnapshot()` equality to account for `meta`.
- acceptance: uuid stable across reloads; nothing lost from v160 data; `meta` not in `HistorySnapshot`; unknown versions kept and never overwritten.
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 9: updatedAt / revision bump rule
- status: PENDING
- depends_on: [8]
- model: sonnet
- review: batch-3
- goal: D5/D6.
- files:
  - `src/store/tripStore.ts`
  - `src/store/tripStore.test.ts` (or new `src/store/tripMetaBump.test.ts`)
- steps:
  1. In the history subscriber, in the branch where `past.push` happens, include `meta: bumpTripMeta(state.meta, new Date().toISOString())` in the subscriber's `setState` payload. Restructure the guard so `setState` always runs when a real change was recorded. The nested notification is harmless because `meta` is not in `snapshotOf`.
  2. In `undo()` and `redo()`, add `meta: bumpTripMeta(get().meta, now)` to their `set` payload. Mark both lines with the comment `// D6: history navigation counts as an edit for sync`.
  3. Tests with fake timers. One test per group:
     - bumps by exactly 1: one representative action from each action family in Digest A;
     - no bump: an action call that changes nothing (e.g. `setTripName` with the same name);
     - no bump: `hydrateExchangeRates`, `loadSnapshot`, `resetTrip`, `markClean`, `persist.rehydrate()` with repairable data, `adoptMeta`;
     - undo and redo: each +1, and `updatedAt` moves forward;
     - uuid and createdAt never change.
- acceptance: Bump happens only on recorded edits and undo/redo; existing history tests untouched and green.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 10: Exchange-rate provenance
- status: PENDING
- depends_on: [9]
- model: sonnet
- review: batch-3
- goal: Brief item 8.
- files:
  - `src/store/types.ts`
  - `src/store/tripStore.ts`
  - `src/store/saveSlotStore.ts`
  - CostSummary.tsx (path from Digest A)
  - CostSummary.test.tsx
  - CoupleCard.test.tsx
  - `src/store/tripStore.test.ts`
  - `src/lib/tripDocument/validateFields.ts`
  - `src/lib/tripDocument/__tests__/validateFields.test.ts`
- steps:
  1. types.ts: `RateSource`, optional provenance fields on `ExchangeRate`, `RateRefresh` type (D32).
  2. `hydrateExchangeRates(refresh)`: same loop over `refresh.rates`. For updated or new non-overridden entries, also set `fetchedAt: refresh.fetchedAt`, `asOf: refresh.updatedAt || null`, `source: refresh.source ?? 'frankfurter'`. Overridden entries untouched. `suppressHistory` handling unchanged.
  3. CostSummary: `hydrateExchangeRates(tripRatesQuery.data)`.
  4. `normalizeExchangeRates`: validate provenance when present - `fetchedAt` ISO-parseable else null; `asOf` valid date-only else null; `source` must be `'frankfurter'` else null. Never add the keys when absent.
  5. `snapshotsEqual`: also strip `fetchedAt`/`asOf`/`source` from each rate (D27).
  6. Verify by reading `sameOverrides` that it compares only currency/rate of overridden entries. If it compares whole objects, restrict it to `currency`, `rateToUSD`, `isOverridden`.
  7. Update the test call sites listed in Digest D to the new argument shape.
  8. Add tests:
     - provenance written;
     - refresh does not set `isDirty`, create undo steps, or bump `meta`;
     - old rates without provenance load unchanged (no keys added);
     - `snapshotsEqual` true across a refresh that changes only provenance.
- acceptance: Provenance present on fetched rates; no revision bump or undo step from refresh; legacy rates stay unknown.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 11: Save-slot store on the factory, slot schema v2, quarantine, fork rule
- status: PENDING
- depends_on: [10]
- model: sonnet
- review: own
- review_reason: Migrates the live slots key and changes the slot schema.
- goal: Brief items 6, 9 (slots) and the fork part of 4.
- files:
  - `src/store/saveSlotStore.ts`
  - `src/store/types.ts`
  - `src/store/tripStore.ts` (bridge registration only)
  - slotDetails.ts
  - `src/store/saveSlotStore.test.ts`
  - `src/store/tripStops.test.ts` and `src/store/tripExtraCurrencies.test.ts` (the `toBe(1)` lines)
  - slot fixtures and tests that construct `SaveSlot` literals: slotDetailsFixtures.ts, SlotCard.test.tsx, slotDetails.test.ts, SlotDetailsDrawer.test.tsx, useSlotDetails.test.tsx, slotUndo.test.ts, SaveDataPanel.test.tsx, others reported by `tsc`
  - `src/store/persistedData.characterization.test.ts`
- steps:
  1. types.ts: `SAVE_SLOT_SCHEMA_VERSION = 2`; `SlotOrigin`; `SaveSlot` gains required `id`, `origin`, `sortOrder` and optional `deletedAt`; `PersistedSlotV2` type (D11). Fix every literal `tsc` reports by adding `id: 'slot-<n>'`, `origin: 'local'`, `sortOrder: <slotIndex>`. Leave fixture `schemaVersion: 1` values as they are; where a fixture uses another number to mean "unsupported", change it to 99.
  2. Add `deriveSlotSummary(data)` using the exact expressions `saveToSlot` uses today; use it in `saveToSlot`, `saveCopyToSlot`, `renameSlotTrip` and hydration.
  3. Factory config: id `saveSlots`, version 1, scope `'sync'`. `partialize`: `{slots: slots.map(toPersisted), labels}`, where `toPersisted` strips the five derived fields for readable slots and passes slots with `schemaVersion > 2` through verbatim.
  4. `needsMigration(state)`: `slots` is not an array, OR length > `MAX_SAVE_SLOTS`, OR any non-null slot that is unreadable-invalid, has `schemaVersion` missing or < 2, lacks a string `id`, or lacks a valid `data.meta`.
  5. `migrate`, per slot by index:
     - null stays null;
     - not a record, or `data` fails `hasRequiredTripShape` after `sanitizeSnapshot` -> quarantine entry `{reason: 'invalid-slot', raw: {slotIndex, slot}}`, slot becomes null;
     - numeric `schemaVersion > 2` -> kept verbatim;
     - otherwise v2 record: `id = existing string id ?? ctx.newUuid()`, `origin: 'local'`, `sortOrder: index`, `data` = `migrateTripDocument(data, {peerUuid, fallbackUpdatedAt: savedAt, now})`.
     - `peerUuid(tripId)` returns the working trip's uuid when `ctx.peer('trip')` has the same `tripId` and a valid `meta.uuid`, but only for the FIRST slot with that tripId.
     - Document `unsupported` -> keep the slot verbatim and set nothing else.
     - Entries beyond `MAX_SAVE_SLOTS` -> quarantine `{reason: 'slot-overflow'}`.
     - Labels handling unchanged.
  6. `validate` (merge): the existing `normalizePersistedSaveSlotState` logic adapted. It rebuilds in-memory slots (`deriveSlotSummary`, `slotIndex`/`sortOrder` = index). For slots with `schemaVersion > 2` it synthesizes safe display fields (`String(raw.tripId ?? raw.data?.tripId ?? '')`, likewise `tripName`, counts 0, `targetCurrency ''`) under the verbatim spread. It never returns null for a slot the migration kept.
  7. Delete `persistNormalizedSlots` and the unconditional rewrite.
  8. `migrateSlot`/`loadFromSlot`: accept any readable schema (D11); newer -> existing unsupportedSave toast. slotDetails.ts:72: `!isReadableSlotSchema(slot.schemaVersion)` -> `unavailable: 'schema'`.
  9. Actions:
     - `saveToSlot` stores `ensureTripMeta(snapshot)`; keeps `id` if the slot is occupied, else new; `origin: 'local'`; `schemaVersion: 2`.
     - Fork rule D9: add `findSlotIndexByUuid(slots, uuid, excludeIndex?)`; add `registerWorkingTripBridge`. tripStore registers `{getUuid: () => useTripStore.getState().meta.uuid, adoptMeta}` right after store creation.
     - `saveCopyToSlot`: `copy.meta = forkTripMeta(ensureTripMeta(source).meta, now)`.
     - `swapSlots`: reassign `slotIndex` and `sortOrder` by position.
     - Every action still replaces `slots`/`labels` by reference (slotUndo contract).
  10. Replace the L33-35 comment with a pointer to `docs/data-sync-readiness.md`.
  11. Tests:
      - v160 slots migrate once (backup key, ids, `origin`, `sortOrder`, `meta.updatedAt === savedAt`, derived fields absent from storage and present in memory);
      - working trip and slot 0 share a uuid in BOTH hydration orders (use `persist.rehydrate()` on each store in each order after `localStorage.clear()` + seed);
      - a second rehydrate writes nothing and ids are stable;
      - schema 99 slot kept in place and in storage after a subsequent save to another slot;
      - invalid slot and 4th slot appear in the quarantine key;
      - save to the same slot keeps uuid and id;
      - save to another slot while the home slot holds the same uuid and the label differs -> new uuid, `forkedFrom`, working trip adopts it and is not dirty;
      - save copy forks;
      - duplicate-label refusal unchanged;
      - slotUndo tests green.
  12. Turn on the remaining Phase 1 todo tests for slots.
- acceptance: No slot is ever dropped; v1 slots readable and migrated once; fork rules hold; UI tests green with fixture-only edits.
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 12: Same-trip decisions move from tripId to uuid
- status: PENDING
- depends_on: [11]
- model: sonnet
- review: own
- review_reason: Changes which slot is treated as the working trip's home (overwrite target).
- goal: Rest of brief item 4: every comparison listed in Digest B uses `sameTrip`.
- files:
  - `src/store/saveSlotStore.ts`
  - `src/store/tripStore.ts`
  - importedTripGuard.ts
  - saveActions.ts
  - `src/components/SaveDataPanel/useImportTrip.ts`
  - `src/components/SaveDataPanel/SaveDataPanel.tsx`
  - usePanelMode.ts
  - useSlotDetails.ts
  - Topbar.tsx
  - TripToolbar.tsx
  - useTripSaveStatus.ts
  - their tests: importedTripGuard.test.ts, saveActions.test.ts, usePanelMode.test.ts, useSlotDetails.test.tsx, useTripSaveStatus.test.ts, saveSlotStore.test.ts, tripStore.test.ts, SaveDataPanel.test.tsx, TripToolbar.test.tsx, Topbar test
- steps (each is a mechanical replacement at the cited seam; change nothing else in these files):
  1. saveSlotStore: `findRelatedOlderSlotIndex` and `getTripSaveStatus` match with `sameTrip(refOfSnapshot(snapshot), refOfSlot(slot))`. `findDuplicateTripId` and `findSlotIndexByTripId` stay label-based. Export `findSlotIndexByTrip(slots, ref, excludeIndex?)`.
  2. tripStore: `hasDuplicateSavedTripId(tripId)` ignores slots where `sameTrip(refOfSlot(slot), {tripId: current.tripId, uuid: current.meta.uuid})` and both have a uuid (D10).
  3. importedTripGuard: store `guardedUuid`; `markImportedTripMatchesSlot(uuid)`; `shouldConfirmFirstSave(uuid)`.
  4. saveActions.ts:
     - :243/:251/:265 pass and compare `meta.uuid` (the undo callback compares `current.meta.uuid === guardedUuid && tripIdentityRevision`);
     - :285 duplicate check stays label-based via `findSlotIndexByTripId`;
     - saveCopy keeps passing `[liveTripId]`.
  5. useImportTrip.ts:62-67: `findSlotIndexByUuid(slots, adjusted.meta?.uuid) >= 0 ? markImportedTripMatchesSlot(uuid) : clearImportedTripGuard()` (D36).
  6. SaveDataPanel.tsx: lines :288-296, :402-410, :477-478, :631, :721 use `sameTrip` with `refOfSlot(slot)` and the live `{tripId, uuid: meta.uuid}` (select `meta` from the trip store alongside `tripId`). `PickSource` object gains `uuid?: string`. No other change to this file.
  7. useSlotDetails.ts:48 cache key: `${slot.data.meta?.uuid ?? slot.tripId}:${slot.savedAt}`.
  8. Topbar.tsx / TripToolbar.tsx: they already go through `findRelatedOlderSlotIndex`/`getTripSaveStatus`; adjust only if they pass a bare `tripId`. TripToolbar.test.tsx mock: use `sameTrip`.
  9. New tests:
     - changing `tripId` on a trip loaded from a slot keeps that slot as home (status unsaved-changes, same slot index);
     - a trip can be renamed back to its own slot's label;
     - a slot with the same label but a different uuid is NOT home, and saving elsewhere is refused as duplicate;
     - the guard triggers on a uuid match only.
- acceptance: No `tripId ===` same-trip comparison remains at the listed seams (grep `\.tripId ===` and `tripId !==` in `src` and justify each survivor in `result`); the 6-digit rule and duplicate-label toast unchanged.
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 13: XLSX v2 (both formats)
- status: PENDING
- depends_on: [12]
- model: sonnet
- review: batch-4
- goal: Brief item 10 per D33-D35.
- files:
  - `src/lib/xlsx/types.ts`
  - `src/lib/xlsx/constants.ts`
  - single-sheet builder and parser
  - three-sheet builder and parser
  - `src/lib/xlsx/importWorkbook.ts`
  - `src/lib/xlsx/exportWorkbook.ts`
  - `src/lib/xlsx/validate.ts`
  - `src/lib/xlsx/__tests__/exportWorkbook.test.ts`
  - `src/lib/xlsx/__tests__/importWorkbook.test.ts`
  - `src/lib/xlsx/__tests__/extraCurrencies.test.ts`
  - `src/lib/xlsx/__tests__/metaRoundTrip.test.ts` (new)
- steps:
  1. `XLSX_SCHEMA_VERSION = 2`; add the nine labels as constants (`META_LABELS`).
  2. `RawImport` gains `schemaVersion?: number`, `rawMeta?: Record<string, string>`, `rawRateProvenance?: {fetchedAt?: string; source?: string; asOf?: string}`.
  3. exportWorkbook: add `meta` to the explicit `exportable` list.
  4. Builders: write the nine rows per D33. Empty values are written as `''`. Global provenance = fields of the non-overridden rate with the greatest `fetchedAt`, else `''`.
     - Single-sheet: rows 10-18, row 9 unchanged.
     - Three-sheet: directly after the Trip End Date / optional Extra Currencies row.
  5. Parsers:
     - single-sheet reads `schemaVersion = Number(get(1, 1))` and scans col A rows 10-40 for the labels;
     - three-sheet reads from its existing `meta` map (`meta['schema']` and the labels).
     - All existing hard-coded reads unchanged.
  6. importWorkbook: schema handling per D34 - NaN/missing -> 1; > 2 -> push the warning `'Workbook schema <n> is newer than supported (2); imported best-effort.'` and `reportDataIssues('xlsx-import', ...)`.
  7. validate.ts:
     - build `meta` from `rawMeta` via `repairTripMeta` when a `Trip UUID` cell is present (invalid uuid -> new uuid plus warning);
     - `createTripMeta(now)` when absent (no warning);
     - Document Schema > current -> warning, value set to current;
     - add `meta` to the explicit return list;
     - apply global provenance to every non-overridden rate, validated as in Phase 10.
  8. Update position assertions only where the schema value itself is asserted (1 -> constant).
  9. New tests, both formats:
     - round trip keeps uuid, createdAt, updatedAt, revision, forkedFrom and rate provenance;
     - an inline v1-layout workbook (built without the new rows, with schema 1 and with no schema cell) imports with a NEW uuid and unknown provenance;
     - invalid uuid cell -> new uuid plus warning;
     - schema 3 -> imported plus warning;
     - `T:V` and `X` column positions unchanged (existing `rows[0][23] === 'Cost Links'` stays green).
- acceptance: Old files import; new exports carry all new fields; no cell outside the allowed free areas is used.
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`
- result:

### Phase 14: Duplicate cleanup
- status: PENDING
- depends_on: [13]
- model: haiku
- model_reason: Mechanical import replacements and deletions, verified by `tsc` (noUnusedLocals).
- review: batch-4
- goal: Remove the duplicates named in the brief.
- files:
  - `src/store/settingsStore.ts`
  - `src/store/disclosureStore.ts`
  - `src/store/tripRoute.ts`
  - `src/components/SaveDataPanel/useImportTrip.ts`
  - ImportConfirmDialog (import line only)
  - `src/lib/xlsx/constants.ts`
  - `src/store/safeStorage.ts`
- steps:
  1. Replace the three local `isRecord` functions with `import { isRecord } from '@/lib/isRecord'`. Only do this if the local body is equivalent - `typeof v === 'object' && v !== null`, with or without an `Array.isArray` exclusion matching the shared one. If a body differs, leave that one and report.
  2. Export `ImportRateMode` from settingsStore only; useImportTrip imports and re-exports nothing; ImportConfirmDialog imports it from settingsStore.
  3. Delete the dead constants `SUMMARY_KEYS`, `SS_SCHEMA_ROW`, `SS_TRIP_ID_ROW`, `SS_EXCHANGE_RATE_LABEL_ROW` after grep confirms zero uses.
  4. Delete `src/store/safeStorage.ts` only if grep shows no importer; otherwise leave it.
  5. Grep `src` (excluding tests) for the eight key literals; any hit outside `src/store/persist/keys.ts` is replaced with `storageKey(id)`.
- acceptance: No behavior change; `tsc` clean.
- checks: `npx tsc -b`; `npx vitest run`
- result:

### Phase 15: Documentation and final acceptance sweep
- status: PENDING
- depends_on: [14]
- model: sonnet
- review: batch-4
- goal: Document the sync contract; verify the brief's acceptance list end to end.
- files:
  - `docs/data-sync-readiness.md` (new)
  - `src/store/persist/__tests__/scopes.test.ts` (new or extended)
  - `src/store/persistedData.characterization.test.ts`
- steps:
  1. Write the doc with these sections (content from D1-D38, checked against the code):
     - sync-vs-device-local table per store AND per field;
     - trip document shape and the three version numbers;
     - identity rules (same trip, fork, tripId as label);
     - bump rules including the undo decision;
     - slot record v2;
     - rate provenance;
     - canonical empty date;
     - deletion shape / `Tombstone`;
     - storage keys, backup and quarantine keys and how to restore from them;
     - the hydration gate and the known pre-hydration `getState()` readers (ExportPopover, SaveDataPanel:750, currencyStore, getNewTripDefaults, main.tsx, i18n);
     - what a later sync must add.
  2. Scope registry test pinning the D31 table for all 8 stores.
  3. Final sweep test: seed ALL eight v160 fixtures at once, rehydrate all stores, and assert:
     - content equality;
     - backup keys for migrated keys;
     - no quarantine keys;
     - a second rehydrate of all stores performs zero writes and leaves uuids and slot ids identical.
  4. Confirm no `it.todo` from Phase 1 remains; run all checks; run `npm run i18n:check` to prove no catalog drift.
- acceptance: Every bullet of the brief's ACCEPTANCE list is covered by a named test (list the test names in `result`).
- checks: `npx tsc -b`; `npx vitest run`; `npm run build`; `npm run i18n:check`
- result:

## Decisions and deviations
None yet. Workers record any deviation here with phase number and reason.

## Risks and open questions
Questions for the user at Gate 1:

- **Q1. Undo/redo bump (D6).** The plan bumps revision and updatedAt on undo/redo so a cloud copy never misses the undone state. This contradicts a literal reading of the acceptance line "undo ... don't bump updatedAt". Confirm, or choose "no bump" (two lines and two tests in Phase 9).
- **Q2. Renaming the 6-digit tripId no longer makes a "new trip".** Today a trip loaded from a slot whose tripId is edited becomes unsaved-new. With uuid identity it stays the same trip, and quick save overwrites its home slot with the new label. This follows from brief item 4 but is user-visible. Confirm.
- **Q3. Old XLSX whose tripId matches a slot.** Today it is treated as that slot's trip, with an overwrite-confirm guard. With "old XLSX = new uuid" it becomes a separate trip with a duplicate label: no guard, saving to another slot shows the existing duplicate-ID toast, saving onto that slot replaces it. Confirm, or ask for a label-match fallback for the guard.
- **Q4. Newer-version data.** A whole key written by a newer app version is copied to quarantine, the app runs on defaults, and writes to that key are blocked for the session (console warning only, no UI). Acceptable, or is a visible notice wanted (needs 5 locale strings, currently out of scope)?
- **Q5. Newer XLSX schema.** Imported best-effort with a warning rather than refused (D34). Confirm.
- **Q6. Rollback.** If v1.6.0 code runs against migrated data: the trip key works (meta is dropped, then re-adopted on roll-forward, possibly with a new uuid if no slot holds the trip); v2 slots show "unsupported save" until roll-forward; backup keys allow manual restore. Acceptable?
- **Q7. Settings "explicit" heuristic for existing users (D28).** A stored value equal to the default is treated as not explicitly chosen. A user who deliberately chose a default could later be overridden by a cloud value. Acceptable?
- **Q8. Backups are never auto-deleted in this change** (storage roughly doubles for trip + slots once). Confirm that removal is a later release.
- **Q9. Timezone split is logical** (per-field scope, same key), not two storage keys (D30). Confirm.
- **Q10. Legacy `createdAt` is null** and the legacy working trip's `updatedAt` is null (D3). D1 columns must allow NULL.

Risks:
- Two tabs opening at the exact first migration can still race; compare-and-swap narrows the window but localStorage has no atomic compare-and-swap. A stale v1.6.0 tab can strip `meta`; re-migration recovers the uuid only when a slot holds the trip.
- Assumptions made without file access - workers STOP if any is false:
  - `tripRoute.ts` and `types.ts` are store-free;
  - `getTripSaveStatus` uses `snapshotsEqual`;
  - slot summary fields are plain derivations of `data`;
  - zustand 5 accepts a custom synchronous `PersistStorage`;
  - `docs/` may need creating;
  - the test folder convention is `src/test/`.
- Fixture churn in Phases 8, 11 and 12 is large (SaveDataPanel.test.tsx has 73 tests); the rule "never weaken content assertions" applies.
- Tests that assert `localStorage.length` or exact key sets will see backup keys; update them to filter by key.
- `console.warn` output from issue reporting may trip tests that spy on console; such tests clear or allow `[data]` warnings.
- Full validation on load is new: an unexpected but currently working data shape could be "repaired". Phase 1 fixtures and Phase 3's zero-issue assertion on v160 data guard this.

---

## Per-phase review grouping rationale
- **batch-1 (Phases 1-2):** tests, fixtures and pure new modules; no live path touched.
- **own (Phase 3):** first change to live load paths in three subsystems.
- **batch-2 (Phases 4-5):** factory in isolation plus four low-stakes device-local stores; reviewing them together checks the factory against real use.
- **own (Phase 6):** settings migration and startup write-back removal.
- **batch-3 (Phases 7, 9, 10):** pure identity modules, the bump rule and rate provenance - small, well-tested, no storage migration. Phase 8's own review exercises Phase 7 in between.
- **own (Phases 8, 11, 12):** migration and write-back of the trip key, slot schema v2 with quarantine, and the identity switch that decides overwrite targets - each can lose or misattribute user data.
- **batch-4 (Phases 13-15):** file format, mechanical cleanup and docs; none migrates browser storage.

## Parallelism
Sequential by default. Safe exceptions, with disjoint file sets:
- Phase 4 can run in parallel with Phase 3 once Phase 2 is done. Phase 4 touches only `src/store/persist/**` and `safeStorage.ts`; Phase 3 touches tripStore, saveSlotStore and xlsx `validate.ts`.
- Phase 7 can run in parallel with Phases 4-6 once Phase 3 is done. It touches only `src/lib/tripDocument/**` and `types.ts`; Phase 6 does not edit `types.ts`.

Everything from Phase 8 onward shares `tripStore.ts` / `saveSlotStore.ts` and must be strictly sequential.
