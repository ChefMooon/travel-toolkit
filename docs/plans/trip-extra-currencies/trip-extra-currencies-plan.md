---
title: "Trip Extra Currencies - Implementation Plan"
plan_profile: FULL
status: COMPLETED
verification_status: PASSED
current_phase: 4 / 4
created: 2026-11-06
last_updated: 2026-11-06
---

# Overall Plan Completion Status

* **Total Phases Completed:** 4 / 4
* **Summary of Outcome:** All four implementation phases and the requested accordion refinements are complete. Current validation PASSED: i18n check, typecheck, the two-worker full test suite (126 files / 1,356 tests), and production build/prerender. Earlier default-parallel runs had load-sensitive failures that passed on individual reruns and in the stable full-suite retry; the build emitted the existing non-blocking large-chunk warning. The optional user-owned desktop/375 px browser check remains NOT RUN pending user attestation; see Phase 4 evidence for its reason and owner.

# Specification & Overview

### 1. Scope & Objective
- **Goal:** Let a trip use currencies from outside its region. A London to Tokyo trip stays on region Europe and adds JPY. Every currency a trip uses must appear in every currency dropdown on the Trip Cost page and be fetched as a live rate.
- **In-Scope:**
  - Fix the existing bug that a cost in a currency outside the region loses its dropdown option and its live rate (Phase 1, ships alone).
  - An optional per-trip `extraCurrencies` list in the trip store, undo/redo history, persistence, save slots, and both Excel schemas.
  - A chip list plus "Add currency" control in the Trip Information card.
- **Out-of-Scope (do not touch):**
  - The `/currency` converter (`src/features/currency/CurrencyTool.tsx`, `useCurrencySnapshot.ts`, `src/store/currencyStore.ts`).
  - New-trip defaults (`getNewTripDefaults` in `src/store/tripStore.ts`) and the settings store.
  - Region or currency suggestions derived from route stops.
  - Any change to the 14 supported currencies (`CURRENCIES` in `src/store/types.ts`) or to `REGIONS`.
  - Any bump of `SAVE_SLOT_SCHEMA_VERSION` or `XLSX_SCHEMA_VERSION`.
  - Changing `getAvailableCurrencies(region)`. It stays exactly as is for the converter and new-trip defaults.

### 2. Technical Constraints & Architecture
Facts verified at commit `f731a89` (re-check with the listed command if a task fails to find a symbol):

- `src/store/types.ts` has `CURRENCIES` (14 codes), `REGIONS`, `ALWAYS_AVAILABLE_CURRENCIES = ['CAD','USD']`, `getAvailableCurrencies(region)` (sorted union of region currencies, USD and CAD), `getDefaultCurrency(region)`, and `interface TripSnapshot` with `stops?: Stop[]` as the last optional trip-content field before `exchangeRates`.
- `src/features/currency/useTripRates.ts` takes `region`, and uses query key `['currency','snapshot','USD', region]`. `src/features/currency/useCurrencySnapshot.ts` uses `['currency','snapshot', baseCurrency, region]`. For `baseCurrency = 'USD'` the two keys collide, and once trip rates fetch different quotes than the converter they would poison each other's cache.
- `useTripRates(region)` has exactly one production caller: `src/components/CostSummary/CostSummary.tsx` (`useTripRates(region)`). Tests mock it in `CostSummary.test.tsx` and `TripPrintView.test.tsx`; `useTripRates.test.ts` mocks `@/store/types` with only `getAvailableCurrencies` and mocks `@tanstack/react-query` with only `useQuery`.
- Currency dropdown sources today, each calling `getAvailableCurrencies(region)`: `CostLedger.tsx` (`availableBulkCurrencies`, used by the Default currency Select, `BulkActionBar` via its existing `currencies` prop, and the default/bulk currency effect), `CostSummary.tsx` (`availableCurrencies`, used by the "Convert to" Select), `CostRow.tsx` (currency Select near the `cur-select` class), `EditRow.tsx` (the `${fieldPrefix}-currency` Select). `CostRow` and `EditRow` each read `region` from the store.
- `fetchCurrencySnapshot(base, quotes)` in `src/features/currency/currencyData.ts` builds `?base=USD&quotes=A,B,C` and returns `rates` keyed by quote plus `updatedAt` and `fetchedAt`. `hydrateExchangeRates` in the trip store ignores `USD` and adds a rate for every other key it receives.
- Persistence pattern to copy is `stops`, added by the trip-destinations work (`docs/plans/trip-destinations/trip-destinations-plan.md`, status COMPLETED). `stops` is registered in the store at: `initialState`, `HistorySnapshot`, `snapshotOf`, `same`, `getSnapshot`, `loadSnapshot` (including the baseline passed to `snapshotOf`), persist `merge`, and `partialize`, plus `useTripSaveStatus.ts` and `sanitizeSnapshot` in `src/store/saveSlotStore.ts`. Find each with `grep -n "stops" src/store/tripStore.ts src/store/saveSlotStore.ts src/store/useTripSaveStatus.ts`.
- `sanitizeSnapshot` (`src/store/saveSlotStore.ts`) runs on every rehydrate and on every comparison; `snapshotsEqual` compares `JSON.stringify` of two sanitized snapshots, so key presence and key order matter. It currently ends with `delete sanitized.stops; sanitized.stops = stops;`.
- `normalizePersistedSlot` drops any slot whose `region` is not a string and runs before `migrateSlot`. Do not change `region`'s type or add `extraCurrencies` to its required-field check.
- Excel layouts (verified in `src/lib/xlsx/`):
  - Single sheet: `singleSheetBuilder.ts` writes `rows[0..8]` in columns A:B (Summary, schema, Trip ID, Trip Name, Global Markup, Region, Trip Currency, Trip Start Date, Trip End Date). `rows[9]` is free in columns A:B but is shared with other blocks: the Travelling Party block starts at column D row index 2, so row index 9 also holds the eighth party row, and cost, exchange and stop rows land on it too. Never assign `rows[9] = [...]` (it would erase those cells); call `ensureRow(rows, 9)` and then set `rows[9][0]` and `rows[9][1]`. `singleSheetParser.ts` reads Summary values with `str(row, 1)` for rows 2 to 8.
  - Three sheet: `threeSheetBuilder.ts` builds `summaryAoa` as the key rows, then an empty row `[]`, then `['Exchange Rates']`. `threeSheetParser.ts` reads Summary rows as `meta[key] = value` until the row whose first cell is `Exchange Rates`.
  - `exportWorkbook.ts` builds `exportable` by listing fields explicitly, so a new field is dropped unless added there.
  - `validate.ts` `validateImportedSnapshot(raw, warnings, stats)` returns an explicit object; `VALID_CURRENCIES` is built from `CURRENCIES`. `RawImport` (in `types.ts`) is `Partial<ExportableSnapshot>` plus raw fields, so a parsed `extraCurrencies?: string[]` fits without a new raw type.
  - Existing tests assert fixed single-sheet positions (`aoa[0][3]`, `[8]`, `[11]`, `[19]`) and the three-sheet row layout; they must still pass unchanged.
- UI building blocks: `src/components/Select/Select.tsx` (props `id`, `value`, `options`, `getOptionLabel`, `onChange`, `aria-label`, `className`, `style`, `disabled`, `data-testid`; the `value` must be one of `options`; no placeholder prop). `src/components/RegionSelector/RegionSelector.tsx` renders `.trip-information-fields` (region Select plus two DatePickers) followed by `<RouteEditor />`. `src/index.css` holds all CSS; `.currency-provider-chip` is an existing small-chip style to imitate.
- i18n: English is `src/i18n.ts`; the other four catalogs are `src/i18n/locales/es-ES.ts`, `es-MX.ts`, `fr-CA.ts`, `fr-FR.ts`. Keys must be literal strings with plain string values (checked by `scripts/check-i18n-catalogs.mjs`). Each locale line is a long single-line object entry; add new keys as a new line next to the `tripInformation:` line, not inside an existing line. Excel labels stay English.
- Real commands (from `package.json`): `npm run typecheck` (`tsc -b`), `npm run test -- --run` (Vitest 4), `npm run i18n:check`, `npm run build` (`tsc -b && vite build && node scripts/prerender.mjs`). There is no lint script. `@tanstack/react-query` is v5 (`keepPreviousData` is a named export).
- Test note from the destinations work: under a full-suite run on a loaded machine a few tests time out at 5s (a different few each run). Re-run a timed-out file on its own before treating it as a failure; give any new heavy test a 30s timeout with `vi.setConfig({ testTimeout: 30_000 })`.

### 3. Roles & Delegation

| Role | Agent or session | Model | Responsibility |
| --- | --- | --- | --- |
| Planner | helm-brainstorm (Claude Code) with user | Not assigned for downstream use | Plan authoring and scope ownership |
| Implementer | Implement child session | gpt-6-luna (reasoning_effort: medium) | Implementation and phase evidence |
| Validator | Validate child session | gpt-6-luna (reasoning_effort: medium) | Final validation against the plan |

### 4. Decisions & Change Log
All decisions below are closed. Implementers must not reopen them; if one cannot be followed, stop and report instead of choosing an alternative.

| Decision | Source and date | Supersedes | Affected scope or acceptance criteria |
| --- | --- | --- | --- |
| Keep `region: Region` a string; add `extraCurrencies?: string[]` to `TripSnapshot` with no schema bump. Do not change `normalizePersistedSlot` or its required-field check. | Original approved plan, 2026-11-06 | None | Phase 2 |
| `getTripCurrencies({ region, extraCurrencies, costs, targetCurrency })` returns the sorted, unique union of: `getAvailableCurrencies(region)`, `extraCurrencies`, every cost's `currency`, and `targetCurrency`. Lives in `src/store/types.ts`. `extraCurrencies` is optional. | Original approved plan, 2026-11-06 | None | Phases 1, 2 |
| `normalizeExtraCurrencies(raw: unknown): string[]` lives in `src/store/types.ts`: non-array gives `[]`; each entry must be a string, is trimmed and uppercased, kept only if in `CURRENCIES`; result deduped and sorted. Every load and import path uses it. | Original approved plan, 2026-11-06 | None | Phases 2, 3 |
| Extras never become the default entry currency; `getDefaultCurrency(region)` is unchanged. Changing region keeps extras. | Original approved plan, 2026-11-06 | None | Phase 2 |
| An empty list equals a missing field. `sanitizeSnapshot` deletes the key when empty, and re-adds it last when non-empty, so legacy slots stay JSON-identical. `getSnapshot` always emits the array (empty or not), exactly as `stops` does. | Original approved plan, grounded 2026-11-06 | None | Phase 2 |
| A code is "in use" when any cost has that `currency` or it equals `targetCurrency`. The store's `removeExtraCurrency` is a no-op (no state change, no undo step) for an in-use code, and the UI disables that chip's remove button. Redundant extras (for example JPY after switching region to Asia) are still shown as chips and are removable unless in use. | Brainstorm gap closed by planner, 2026-11-06 | None | Phases 2, 4 |
| `addExtraCurrency` is a no-op for an unsupported code or a code already in `extraCurrencies`. The UI offers only supported codes not in `getTripCurrencies(...)`, so USD, CAD, region currencies, and in-use currencies are never offered. No count limit is needed (at most 14). | Planner, 2026-11-06 | None | Phases 2, 4 |
| Extras alone do NOT count as unsaved work in `hasUnsavedWork` (they are a trip setting like `region`, unlike `stops`). They do mark the trip dirty and participate in undo/redo through `isDirty` and `same`. | Planner, 2026-11-06 | None | Phase 2 |
| `useTripRates` takes the currency list (`useTripRates(currencies: string[])`), fetches `currencies` minus `USD`, uses its own query key `['currency','trip-rates','USD', <sorted quotes joined by ",">]`, and sets `placeholderData: keepPreviousData` so adding a cost currency does not blank the rates panel while the new query loads. | Original plan, key shape and placeholder added by planner, 2026-11-06 | Old shared key `['currency','snapshot','USD',region]` | Phase 1; `docs/DATA-SOURCES-AND-APIS.md` |
| `CostRow` and `EditRow` receive the currency list through a new required `currencies: string[]` prop; `CostLedger` computes the list once with `useMemo`. Do not compute it per row (it iterates all costs). | Original plan, prop decision by planner, 2026-11-06 | `getAvailableCurrencies(region)` inside the rows | Phase 1 |
| Excel: write the `Extra Currencies` row only when the list is non-empty, so trips without extras produce byte-identical workbooks. Value is a comma-and-space joined list (for example `JPY, THB`). Parsers split on commas. | Planner, 2026-11-06 | Original plan wrote the row unconditionally | Phase 3 |
| UI: chips plus an "Add currency" `Select` using a leading empty-string sentinel option labelled by `getOptionLabel`; no new multi-select primitive. | Original approved plan, 2026-11-06 | None | Phase 4 |
| Phases run sequentially; do not run Phases 3 and 4 in parallel. | Planner, 2026-11-06 | Original "Phase 5 Verification" folded into the Phase 4 ledger | All phases |

---

# Execution Plan & Handoffs

## Phase 1: Trip currency list and live rates (bug fix, no data change)
- **Status:** COMPLETED
- **Objective:** Every currency the trip actually uses (region, USD and CAD, cost currencies, the trip currency) appears in every currency dropdown on the Trip Cost page and is fetched as a live rate, using a query key that cannot collide with the converter. No stored data changes; this phase can ship alone.
- **Exit Deliverable:** `getTripCurrencies` exported from `src/store/types.ts` with an optional `extraCurrencies` argument that Phase 2 will start passing.

### Tasks
- [x] In `src/store/types.ts`, directly after `getAvailableCurrencies`, add `getTripCurrencies` to return the sorted unique union of region currencies, optional extras, cost currencies, and target currency. Do not modify `getAvailableCurrencies`.
- [x] Rewrite `src/features/currency/useTripRates.ts` to accept `currencies: string[]`, fetch unique sorted currencies except `USD`, use `['currency', 'trip-rates', 'USD', quotes.join(',')]`, preserve the existing query timing options, and add `placeholderData: keepPreviousData`.
- [x] In `src/components/CostSummary/CostSummary.tsx`, memoize trip currencies from region, costs, and target currency; call `useTripRates(tripCurrencies)`; and use the list for the Convert-to Select.
- [x] In `src/components/CostLedger/CostLedger.tsx`, memoize trip currencies from region, costs, and target currency; use them in the default/bulk currency controls and effects; pass them to both `EditRow` usages and `CostRow`; keep `getDefaultCurrency(region)` unchanged.
- [x] In `src/components/CostRow/CostRow.tsx` and `src/components/EditRow/EditRow.tsx`, accept the required currency-list prop and use it for the currency Select instead of calling `getAvailableCurrencies`.
- [x] Update the hook, row, summary, and ledger tests for the new argument, cache key, currency props, and JPY behavior; add `getTripCurrencies` unit tests in `src/store/types.test.ts`.

### Outcome & Evidence Ledger

| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `getTripCurrencies` returns the sorted unique union of region currencies, USD and CAD, extras, cost currencies and the trip currency | Mandatory | `npm run test -- --run src/components/CostSummary src/components/CostLedger src/components/CostRow src/components/EditRow src/store src/features/currency` | PASS — 25 files / 346 tests; `src/store/types.test.ts` covers union, sort, dedupe, and optional extras. |
| A cross-region cost keeps its dropdown option and live rate | Mandatory | CostSummary and CostLedger tests in the focused run above | PASS — JPY reaches `useTripRates` and Convert-to options; ledger default-currency options include JPY. |
| `useTripRates` does not share a cache entry with `useCurrencySnapshot('USD', region)` | Mandatory | `npm run test -- --run src/features/currency/useTripRates.test.ts` | PASS — 4 tests assert the isolated query key, quotes, and `keepPreviousData`. |
| `getAvailableCurrencies` and the converter are unchanged | Mandatory | Review `git diff -- src/store/types.ts`; `git diff --quiet` on `src/features/currency/CurrencyTool.tsx`, `src/features/currency/useCurrencySnapshot.ts`, and `src/store/currencyStore.ts` | PASS — helper body unchanged; protected converter files unchanged. |
| Project type-checks and the full suite passes | Mandatory | `npm run typecheck`; `npm run test -- --run --maxWorkers=2` | PASS — typecheck succeeded; full suite passed, 123 files / 1,328 tests. Load-sensitive failures from the initial full-suite attempt passed when rerun individually; final two-worker full run passed. |

### Scope & Diff Guardrails
- Do not add `extraCurrencies` to any store, snapshot, or workbook in this phase.
- Do not call `getTripCurrencies` inside `CostRow` or `EditRow`; they only receive the list.
- Do not touch `src/features/currency/CurrencyTool.tsx`, `useCurrencySnapshot.ts`, or `src/store/currencyStore.ts`.

### Phase Record
- **Artifacts created/modified:** `src/store/types.ts`, `src/store/types.test.ts`, `src/features/currency/useTripRates.ts`, `src/features/currency/useTripRates.test.ts`, `src/components/CostSummary/CostSummary.tsx`, `src/components/CostSummary/CostSummary.test.tsx`, `src/components/CostLedger/CostLedger.tsx`, `src/components/CostLedger/CostLedger.test.tsx`, `src/components/CostRow/CostRow.tsx`, `src/components/CostRow/CostRow.test.tsx`, `src/components/EditRow/EditRow.tsx`, `src/components/EditRow/EditRow.test.tsx`.
- **Decisions/deviations:** None
- **Next-phase context:** Phase 2 starts passing the store's `extraCurrencies` into `getTripCurrencies` in `CostLedger.tsx` and `CostSummary.tsx`.

## Phase 2: Trip data (store, history, persistence, save slots)
- **Status:** COMPLETED
- **Objective:** `extraCurrencies` is a first-class trip field that survives undo, redo, autosave reload, save slots, saved copies and trip loading, marks the trip dirty, and leaves legacy saves JSON-identical (no false "unsaved changes").
- **Dependencies:** Phase 1 complete (`getTripCurrencies` exists).
- **Exit Deliverable:** `normalizeExtraCurrencies` exported from `src/store/types.ts`; `useTripStore` exposes `extraCurrencies`, `addExtraCurrency(code)`, `removeExtraCurrency(code)`; `TripSnapshot.extraCurrencies?: string[]`.

### Tasks
- [x] In `src/store/types.ts`: add `extraCurrencies?: string[];` to `TripSnapshot` immediately after `stops?: Stop[];`. Add `export function normalizeExtraCurrencies(raw: unknown): string[]` exactly as specified in the decisions table (uses `CURRENCIES`).
- [x] In `src/store/tripStore.ts`, register `extraCurrencies` everywhere `stops` is registered, placed right after `stops`: the store interface (`extraCurrencies: string[];`), `initialState` (`extraCurrencies: [] as string[]`), `HistorySnapshot` pick list, `snapshotOf`, `same` (use `sameArray(a.extraCurrencies, b.extraCurrencies)`), `getSnapshot`, `partialize`.
- [x] In `tripStore.ts` `loadSnapshot`: compute `const extraCurrencies = normalizeExtraCurrencies(snapshot.extraCurrencies)`; set `sanitizedSnapshot.extraCurrencies = extraCurrencies`; include `extraCurrencies` in the `set({...})` call and in the object passed to `snapshotOf(...)` for the baseline. This is required because `loadSnapshot` spreads the snapshot, so an old snapshot without the field would otherwise keep the previous trip's extras.
- [x] In the persist `merge` of `tripStore.ts`: add `extraCurrencies: normalizeExtraCurrencies(persisted.extraCurrencies)` to the returned object, after `stops`.
- [x] Add actions to the `TripStore` interface and implementation, next to `addStop`/`removeStop`: `addExtraCurrency: (code: string) => void` and `removeExtraCurrency: (code: string) => void`. `addExtraCurrency`: `const [normalized] = normalizeExtraCurrencies([code])`; return without calling `set` if `normalized` is undefined or already in `get().extraCurrencies`; otherwise `set((state) => ({ extraCurrencies: normalizeExtraCurrencies([...state.extraCurrencies, normalized]), isDirty: true }))`. `removeExtraCurrency`: return without calling `set` if the code is not present, or if it is in use (any `state.costs` entry has that `currency`, or `state.targetCurrency` equals it); otherwise `set` a filtered array with `isDirty: true`. Compare codes after uppercasing.
- [x] Do not change `setRegion`, `setTargetCurrency`, `resetTrip` (it already picks up `initialState`), or `getNewTripDefaults`.
- [x] In `src/store/saveSlotStore.ts` `sanitizeSnapshot`: after the existing `sanitized.stops = stops;` line, add `const extraCurrencies = normalizeExtraCurrencies(sanitized.extraCurrencies); delete sanitized.extraCurrencies; if (extraCurrencies.length > 0) sanitized.extraCurrencies = extraCurrencies;` and import `normalizeExtraCurrencies`. Key order must be `... stops, extraCurrencies` on both sides of every comparison.
- [x] In `src/store/useTripSaveStatus.ts`: add `extraCurrencies: state.extraCurrencies` to the `useShallow` snapshot object (after `stops`). Do not use an inline `?? []`. Do NOT change `hasUnsavedWork` or `WorkContent`.
- [x] In `src/components/CostLedger/CostLedger.tsx` and `src/components/CostSummary/CostSummary.tsx`: read `extraCurrencies` from the store with a selector and pass it into `getTripCurrencies` (add it to the `useMemo` dependency arrays).
- [x] Add `src/store/tripExtraCurrencies.test.ts`, modelled on `src/store/tripStops.test.ts`, covering every row of the ledger below. Update deep-equality tests for `getSnapshot()` or store state to accept the new `extraCurrencies: []` key; verify with typecheck and tests.

### Outcome & Evidence Ledger

| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `normalizeExtraCurrencies` accepts only string arrays, uppercases, keeps supported codes, dedupes and sorts; non-arrays give `[]` | Mandatory | `npm run test -- --run src/store/tripExtraCurrencies.test.ts` | PASS — 10 tests. |
| Add and remove actions work, mark the trip dirty, and are each one undo step; add of a duplicate or unsupported code and remove of an in-use or absent code leave state, `isDirty` and undo history unchanged | Mandatory | Same focused test file | PASS — 10 tests cover normalized add/remove, undo/redo, and no-op state/history behavior, including cost and target currency guards. |
| Extras survive undo, redo, save to slot, load from slot, saved copy, and a persisted-state reload (call the persist `merge` or rehydrate as `tripStops.test.ts` does) | Mandatory | Same focused test file | PASS — all listed persistence and history paths exercised. |
| Loading a trip whose snapshot lacks the field clears the previous trip's extras | Mandatory | Same focused test file | PASS — old snapshot loads with empty extras and clean state. |
| A legacy slot with no field reports `saved` (not `unsaved-changes`) and a slot saved with an empty list is JSON-identical to one with the field missing | Mandatory | Same focused test file | PASS — legacy/empty snapshot JSON and save-status assertions pass. |
| A trip with only extras and nothing else does not count as unsaved work | Mandatory | Test of `hasUnsavedWork` in the same file | PASS — extras-only assertion passes. |
| With extras `['JPY']` on a Europe trip, the ledger and summary currency Selects offer JPY; removing the extra drops it unless a cost still uses it | Mandatory | `npm run test -- --run src/components/CostLedger/CostLedger.test.tsx src/components/CostSummary/CostSummary.test.tsx` | PASS — 2 files / 37 tests. |
| `SAVE_SLOT_SCHEMA_VERSION` is still 1 and `normalizePersistedSlot` is unchanged | Mandatory | Review `git diff -- src/store/saveSlotStore.ts`; assert `SAVE_SLOT_SCHEMA_VERSION` remains 1 | PASS — only the import and `sanitizeSnapshot` changed in `saveSlotStore.ts`; version remains 1 and required-field check is unchanged. |
| Project type-checks and the full suite passes | Mandatory | `npm run typecheck`; `npm run test -- --run` (rerun any timed-out file alone) | PASS — typecheck succeeded. Default-parallel full suite had load-sensitive failures; affected files passed individually (TimezoneSelect 9/9; TripPrintView 20/20), then `npm run test -- --run --maxWorkers=2` passed, 124 files / 1,340 tests. |

### Scope & Diff Guardrails
- Do not touch `src/lib/xlsx/` or any component other than `CostLedger.tsx` and `CostSummary.tsx` in this phase.
- Do not add `extraCurrencies` to the required-field check in `normalizePersistedSlot`.
- Do not bump `SAVE_SLOT_SCHEMA_VERSION`.

### Phase Record
- **Artifacts created/modified:** `src/store/types.ts`, `src/store/tripStore.ts`, `src/store/saveSlotStore.ts`, `src/store/useTripSaveStatus.ts`, `src/store/tripExtraCurrencies.test.ts`, `src/components/CostLedger/CostLedger.tsx`, `src/components/CostLedger/CostLedger.test.tsx`, `src/components/CostSummary/CostSummary.tsx`, `src/components/CostSummary/CostSummary.test.tsx`.
- **Decisions/deviations:** None
- **Next-phase context:** Phase 3 adds `extraCurrencies` to `exportable` in `exportWorkbook.ts` and to both builders and parsers. Phase 4 adds the UI that calls `addExtraCurrency` and `removeExtraCurrency`.

## Phase 3: Excel workbooks (both schemas)
- **Status:** COMPLETED
- **Objective:** Extras round-trip through both workbook formats; legacy workbooks and trips without extras are unaffected; unsupported codes warn and are dropped.
- **Dependencies:** Phase 2 complete (`normalizeExtraCurrencies`, `TripSnapshot.extraCurrencies`).

### Tasks
- [x] `src/lib/xlsx/exportWorkbook.ts`: add `extraCurrencies: snapshot.extraCurrencies ?? [],` to `exportable`, after `stops`.
- [x] `src/lib/xlsx/singleSheetBuilder.ts`: after the `rows[8] = ['Trip End Date', ...]` line and before the Travelling Party block, add: `if ((snapshot.extraCurrencies ?? []).length > 0) { ensureRow(rows, 9); rows[9]![0] = 'Extra Currencies'; rows[9]![1] = snapshot.extraCurrencies!.join(', '); }`. Never write `rows[9] = [...]` (see the constraints section). Add `A10:B10: "Extra Currencies" / comma list (only when the trip has extras)` to the layout comment at the top of the function. Do not change any column constant in `constants.ts`.
- [x] `src/lib/xlsx/threeSheetBuilder.ts`: in `summaryAoa`, after the `['Trip End Date', ...]` entry and before the empty `[]` row, insert the `['Extra Currencies', joined]` row only when the list is non-empty (build the array, then conditionally `splice` or build with a spread such as `...(extras.length ? [['Extra Currencies', extras.join(', ')]] : [])`). The empty row and the `Exchange Rates` label must remain in order after it.
- [x] `src/lib/xlsx/singleSheetParser.ts`: read `extraCurrencies` only when row index 9's first cell is `Extra Currencies`, split on commas, trim/drop empty values, and add the list to the returned object.
- [x] `src/lib/xlsx/threeSheetParser.ts`: from `meta['Extra Currencies']` build the same string array (split on commas, trim, drop empties; missing key gives `[]`) and add `extraCurrencies` to the returned object.
- [x] `src/lib/xlsx/validate.ts` `validateImportedSnapshot`: normalize imported extras, count unsupported non-empty codes after trim/uppercase, emit one warning with unique dropped codes in file order, and include normalized extras in the returned snapshot after `stops`.
- [x] Do not change `useImportTrip.ts` or `ImportResult`; the generic warning toast already covers warnings.
- [x] Add `src/lib/xlsx/__tests__/extraCurrencies.test.ts`, modelled on `stopsLinks.test.ts`, covering every outcome in the ledger. Confirm the existing fixed-position assertions in `exportWorkbook.test.ts`, `importWorkbook.test.ts` and `stopsLinks.test.ts` pass unmodified.

### Outcome & Evidence Ledger

| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Single-sheet round trip: a trip with extras `['JPY','THB']`, a party of at least eight groups, costs and stops exports and imports back with the same extras and no other cell damaged | Mandatory | `npm run test -- --run src/lib/xlsx/__tests__/extraCurrencies.test.ts` | PASS — 7 tests; round-trip preserves A10:B10 and shared row-9 party, non-paying traveller, cost, rate, cost-link, and stop cells. |
| Three-sheet round trip returns the same extras, with the blank row and `Exchange Rates` label still in order | Mandatory | Same focused test file | PASS — extras round-trip and precede the blank row and `Exchange Rates`. |
| A trip without extras exports workbooks with no `Extra Currencies` cell or row (layout identical to before) | Mandatory | Same focused test file | PASS — no extras label appears in either schema; legacy row positions remain unchanged. |
| Legacy workbooks (built in the test by omitting the row) import with `extraCurrencies` equal to `[]` | Mandatory | Same focused test file | PASS — tested for both schemas. |
| Unsupported codes (for example `XYZ`) are dropped with the warning above; lowercase and duplicate codes are normalized silently | Mandatory | Same focused test file asserts `warnings` content and the returned list | PASS — both schemas normalize `xyz, jpy, JPY, XYZ, , thb` to `['JPY','THB']` and emit exactly one unsupported-code warning. |
| Existing workbook tests pass unmodified | Mandatory | `npm run test -- --run src/lib/xlsx` | PASS — 5 files / 53 tests, including the existing fixed-position tests. |
| Project type-checks and the full suite passes | Mandatory | `npm run typecheck`; `npm run test -- --run` (rerun timed-out files individually) | PASS — typecheck succeeded. Default-parallel full suite had load-sensitive failures; TripPrintView (20/20) and TimezoneSelect (9/9) passed individually, followed by `npm run test -- --run --maxWorkers=2` passing, 125 files / 1,347 tests. |

### Scope & Diff Guardrails
- Do not change `constants.ts` column or row constants, `COST_HEADERS`, or `XLSX_SCHEMA_VERSION`.
- Do not write `rows[9] = [...]` in the single-sheet builder (use `ensureRow` and per-cell assignment).
- Excel labels stay English; add no i18n keys in this phase.

### Phase Record
- **Artifacts created/modified:** `src/lib/xlsx/exportWorkbook.ts`, `src/lib/xlsx/singleSheetBuilder.ts`, `src/lib/xlsx/singleSheetParser.ts`, `src/lib/xlsx/threeSheetBuilder.ts`, `src/lib/xlsx/threeSheetParser.ts`, `src/lib/xlsx/validate.ts`, `src/lib/xlsx/__tests__/extraCurrencies.test.ts`.
- **Decisions/deviations:** None
- **Next-phase context:** Phase 4 is UI only and does not touch `src/lib/xlsx/`.

## Phase 4: UI, copy, docs and final verification
- **Status:** COMPLETED
- **Objective:** Users can add and remove extra currencies in the Trip Information card, the copy exists in all five locales, the docs describe the new rate behaviour, and the whole feature passes the full automated checks; the browser check is optional user validation.
- **Dependencies:** Phases 1 to 3 complete.

### Tasks
- [x] Add the specified strings to `src/i18n.ts` and the four locale files (`es-ES.ts`, `es-MX.ts`, `fr-CA.ts`, `fr-FR.ts`), translating them in each locale's existing tone and punctuation conventions and using only literal `t('...')` keys in code.
- [x] Create `src/components/ExtraCurrencies/ExtraCurrencies.tsx` and `index.ts` (default export, matching how `src/components/RouteEditor/index.ts` re-exports). Read `useTripStore` fields `extraCurrencies`, `region`, `costs`, `targetCurrency`, and actions `addExtraCurrency`, `removeExtraCurrency`. Render, inside a wrapper with class `extra-currencies`:
  - a heading row with `t('extraCurrencies')` and the hint `t('extraCurrenciesHint')`;
  - a list (`<ul class="extra-currency-list">`) of chips, one per stored extra (sorted order from the store), each showing the code (with `CURRENCY_FLAGS[code]` when present) and a remove `<button type="button">` with `aria-label={t('removeExtraCurrency', { currency: code })}` and an `X` icon from `lucide-react`; for an in-use code the button is `disabled`, `aria-disabled`, and has `title={t('extraCurrencyInUse', { currency: code })}`; when the list is empty show `t('extraCurrenciesNone')`;
  - an "Add currency" control: compute `addable = CURRENCIES.filter((c) => !tripCurrencies.includes(c))` where `tripCurrencies = getTripCurrencies({ region, extraCurrencies, costs, targetCurrency })` (memoized); render `<Select>` with `options={['', ...addable]}`, `value=""`, `getOptionLabel={(v) => (v ? v : t('addExtraCurrency'))}`, `aria-label={t('addExtraCurrency')}`, and `onChange={(v) => { if (v) addExtraCurrency(v); }}`; hide the whole control when `addable` is empty.
- [x] In `src/components/RegionSelector/RegionSelector.tsx`, render `<ExtraCurrencies />` inside `.trip-information-content`, between `.trip-information-fields` and `<RouteEditor />`.
- [x] Add styles to `src/index.css` near `.route-editor`, using theme variables and the specified chip, list, remove-button, hit-target, focus, and disabled-state styles.
- [x] Add `src/components/ExtraCurrencies/ExtraCurrencies.test.tsx` and extend `src/components/RegionSelector/RegionSelector.test.tsx` to cover rendering, adding/removing, filtering, in-use removal state, and chip order.
- [x] Update `docs/ARCHITECTURE.md` and `docs/DATA-SOURCES-AND-APIS.md` for the trip currency list and isolated query key; review `docs/BUNDLE-MAP.md` and leave it unchanged because it has no stale shared-cache claim.
- [x] Run the planned automated command set in the ledger.
- [ ] **Manual Validation:** User-owned desktop and 375 px browser check from UI Validation; not run by the agent and pending user attestation.

### Outcome & Evidence Ledger

| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| A Europe trip can add JPY, enter a JPY cost, and the summary shows a live-rate total in the trip currency | Mandatory | `npm run test -- --run src/components/ExtraCurrencies src/components/RegionSelector src/components/CostSummary src/components/CostLedger` | PASS — 6 files / 65 tests; summary test includes a JPY cost and asserts the live-rate converted total. |
| Add control never offers USD, CAD, region, extra or in-use currencies; in-use chips cannot be removed | Mandatory | `ExtraCurrencies.test.tsx` assertions | PASS — addable options exclude USD/CAD, region and cost currencies; in-use removal is disabled with an explanation. |
| Every new string exists in `src/i18n.ts` and all four locale files, and no key is missing or extra | Mandatory | `npm run i18n:check` | PASS — catalog parity passed for 799 messages. |
| Docs describe the new rate input and key; no remaining claim that trip rates share a cache with the converter | Mandatory | Review updated docs and search for stale shared-cache claims in the three specified files | PASS — architecture and data-source docs updated; `docs/BUNDLE-MAP.md` has no stale claim and remains unchanged. |
| Whole feature and requested accordion refinements: type-check, full tests, i18n parity, and production build pass | Mandatory | `npm run typecheck`; `npm run i18n:check`; `npm run test -- --run --maxWorkers=2`; `npm run build` | PASS — rerun after the accordion refinements: typecheck passed; catalog parity passed for 799 messages; full suite passed, 126 files / 1,356 tests; build succeeded, including prerendering 17 routes. Vite emitted the existing non-blocking large-chunk warning. Earlier default-parallel full-suite runs had load-sensitive failures that passed on individual reruns. |
| Cost Breakdown animation and stable title position | Follow-up | `npm run test -- --run src/components/CostBreakdown/CostBreakdown.test.tsx`; full suite above | PASS — focused component tests passed, 11/11; expanded content animates while the title retains consistent top spacing in both states. |
| Existing saves and workbooks load unchanged (legacy slot reads `saved`; legacy workbook imports with no extras) | Mandatory | Phase 2 and 3 tests pass in the full suite | PASS — legacy save-slot equivalence and legacy workbook imports are covered and pass in the full suite. |
| Browser check at desktop and phone widths: add JPY on a Europe trip, add a JPY cost, see a live-rate total, reload the page and see the chip persist, undo and redo the add | Optional | **Manual Validation:** user performs or attests this check; if an automated browser run is used instead, record the viewport sizes and what was observed. Owner: user. Reason it may stay unrun: depends on live network access to the rates API. | NOT RUN — optional, user-owned check; no user attestation. Live-rate validation also depends on network access to the rates API. |

### Scope & Diff Guardrails
- Do not edit `src/lib/xlsx/`, `src/store/`, or `src/features/currency/` in this phase unless a failing check proves a Phase 1 to 3 defect; if so, record it in the Phase Record and fix minimally.
- Do not add a new multi-select or combobox primitive; reuse `Select`.
- Do not add the new keys to anything except the five catalogs.

### UI Validation
- **Viewport(s):** desktop (about 1280 px wide) and phone (375 px wide, where the Trip tab holds Trip Information).
- **Interactions/states:** Empty state text; add one extra; add several (chips wrap without horizontal scroll); remove an extra; an extra in use by a cost (remove disabled, tooltip text present); region change keeps extras; undo and redo of add and remove; light and dark theme.
- **Requested measurements:** Chip remove button hit target at least 24 px; no horizontal page scroll at 375 px; the Add currency dropdown opens fully visible (not clipped by the card, as happened with the airport suggestions earlier).
- **Preview limitations/fallbacks:** Live rates need network access; if unavailable, verify that the rate request URL includes `JPY` in `quotes` using the browser network log, and mark the live-total part of the manual check as not run with the reason.

### Phase Record
- **Artifacts created/modified:** `src/components/ExtraCurrencies/ExtraCurrencies.tsx`, `src/components/ExtraCurrencies/index.ts`, `src/components/ExtraCurrencies/ExtraCurrencies.test.tsx`, `src/components/RegionSelector/RegionSelector.tsx`, `src/components/RegionSelector/RegionSelector.test.tsx`, `src/components/CostSummary/CostSummary.test.tsx`, `src/components/GroupSetup/GroupSetup.test.tsx`, `src/components/CostBreakdown/CostBreakdown.tsx`, `src/components/CostBreakdown/CostBreakdown.test.tsx`, `src/i18n.ts`, `src/i18n/locales/es-ES.ts`, `src/i18n/locales/es-MX.ts`, `src/i18n/locales/fr-CA.ts`, `src/i18n/locales/fr-FR.ts`, `src/index.css`, `docs/ARCHITECTURE.md`, `docs/DATA-SOURCES-AND-APIS.md`.
- **Decisions/deviations:** Added user-requested follow-up accordion behavior: Extra Currencies is collapsed by default with a reduced-motion-aware animation and tooltip hint; Cost Breakdown uses the same smooth, reduced-motion-aware expansion and keeps its title position stable.
