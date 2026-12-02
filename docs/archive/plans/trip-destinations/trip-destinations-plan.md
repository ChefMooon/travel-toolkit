---
name: trip-destinations
status: COMPLETED
verification_status: PASSED
updated: 2026-11-06
---
# Plan: Trip Destinations

## Status

All nine phases were implemented on `feat/trip-dates`, verified (per phase, then as a whole change), reviewed with `/code-review`, and committed as five commits by area:

1. `feat(trip)`: route stops and cost location links in the data model, persistence and both Excel formats (phases 1-2).
2. `feat(trip)`: route editor, airport search and the mobile Trip tab (phases 3-4).
3. `feat(costs)`: Where picker, date override, bulk assign and ledger filters (phases 5-6).
4. `feat(summary)`: cost breakdown calculation, chart, and internal/client print views (phases 7-9).
5. `feat(save-slots)`: the trip route on saved-slot tickets (added after the original scope; see Decisions and deviations).

Final checks at completion: `npm run typecheck`, `npm run i18n:check` and `npm run build` pass, and every test passes when its file is run on its own. Under a full-suite run on a loaded machine a handful of tests time out at 5s (a different few each run); these are slow tests, not failures, and the heavy tests added here carry a 30s timeout.

Multi-region currency stays out of scope. A separate plan for optional per-trip extra currencies touches the same save and Excel data; land it on top of this work and reconcile `TripSnapshot`, `saveSlotStore` and the Excel layout then.

## Scope brief

### Goal
- **Intended outcome:** a trip has an ordered route, costs say where they belong, and that information drives filters, charts and printable summaries.
- **Affected users or workflows:** people building and pricing trips on the Trip Cost page, and the clients who receive a summary.
- **Why it matters:** cost by location can't be seen today, and there's no printable or client-safe view of a trip.

### In scope

**Route**
- Add, edit, delete and reorder multiple stops in Trip Information.
- Each stop has a label, an optional code and optional arrive/depart dates.
- The destination search covers the full airport list, ranked with major airports first, and always accepts custom text.
- Saved trips keep their own labels, so updating the list can't change them.
- Repeat stops such as London, Paris, London are supported.

**Cost links**
- One Where picker on each cost offers Unassigned, Whole trip, a stop, or a from/to leg, including custom pairs.
- A cost's date comes from its stop and can be overridden.
- Transfer plus a stop means local; Transfer plus a leg means between destinations. No new cost type is needed.
- Where defaults to the last stop used, and the ledger's bulk actions can set it.

**Outputs**
- Ledger filters by location and related fields.
- A by-location breakdown, plus charts by location and type.
- An internal print summary.
- A client summary built as its own view, showing subtotals per stop and per group, plus Travel and General rows, with no individual cost prices and no markup.
- A warning before printing if any costs are Unassigned, or if rates are missing.

**Data and compatibility**
- Existing saves, autosaved trips and Excel files load unchanged and don't appear edited. Their costs show as Unassigned.
- Stops and links survive save slots, undo/redo, persistence and both Excel formats.

**UI intent**
- The route lives in Trip Information.
- On mobile, the Party tab is renamed Trip and holds trip info, route and party.
- On desktop, the Trip Information and Travelling Party cards stay separate.
- New text is translated for every supported locale.

### Out of scope
- A day-by-day itinerary.
- Multi-region currency. Region stays manual and unchanged.
- Working out Region from stops.
- Automatic airport list updates. Refreshes are manual.
- Blocking on date problems.

### Required guards (from the pre-mortem)
- Make Where nearly effortless, with last-stop defaults and bulk assign.
- Add round-trip tests across slots, undo, persistence and both Excel formats.
- Handle missing rates when printing, and show the rate date.
- Land the stages in order: data, then ledger and filters, then charts, then print.

### Acceptance criteria
- A user can add, edit, reorder and delete stops, including custom text and repeat stops, on desktop and mobile.
- Searching a city or code shows major airports first, and any typed text can be kept.
- Every cost can be set to each Where option, individually and in bulk.
- Reordering stops doesn't change what a cost is linked to, and deleting a stop never deletes a cost.
- Date problems show a warning and never block saving.
- Existing saves, autosaves and Excel files load with no data loss and no false "unsaved changes".
- Stops, links and date overrides survive save, load, undo/redo and export/import in both Excel formats.
- Breakdown rows, including Travel and General, add up to the trip total, with any rounding difference handled deliberately.
- Client output contains no markup and no individual cost prices, including in the page's underlying content.
- Printing warns about Unassigned costs and missing rates, and never shows a blank or misleading total.

### Assumptions
- Optional fields are enough, so no schema version bump.
- Deleting a linked stop asks for confirmation and moves its costs to Unassigned, and undo restores them.
- Printing uses the browser's print or Save as PDF, and client output uses the site's current language and the trip currency.
- Client summaries show group names.
- Date checks are warnings only, and trip dates are suggested from stops, never set automatically.

## Objective and scope
Goal: a trip has an ordered route, costs say where they belong, and that data drives ledger filters, breakdowns, charts, an internal print summary and a client summary.

In scope: the brief's route, cost links, compatibility, Excel, outputs, mobile rename and translation requirements, plus its four pre-mortem guards.

Out of scope: day-by-day itinerary; any Region or multi-region currency change; deriving Region from stops; automatic airport updates; blocking on date problems; fixing existing trip-date Excel serial handling; ExportPopover version labels; schema version bumps.

## Conventions and checks
- Test: `npm run test -- --run`
- Type-check: `npm run typecheck` (no lint script exists)
- i18n: `npm run i18n:check`
- Build: `npm run build`
- Styles go in `src/index.css`. Translation entries must be literal keys with plain strings. Every new UI string goes in `src/i18n.ts` and all 4 locale files. Excel labels stay English.

## Design decisions
1. **Stop type.** `Stop { id, label, code?, arriveDate?, departDate? }`. Array order is route order, so there is no `sortOrder`. Ids use `crypto.randomUUID()`. Label is required after trimming. Limits: `MAX_STOPS = 30`, `MAX_STOP_LABEL_LENGTH = 60`, `MAX_STOP_CODE_LENGTH = 4`, added to `TRIP_LIMITS`.
2. **Cost link.** `CostEntry.location?: CostLocation`, where `CostLocation` is `{kind:'trip'}`, `{kind:'stop',stopId}` or `{kind:'leg',fromStopId,toStopId}`. Unassigned means absent, never null. Any two distinct stops form a leg, so custom pairs need no extra type. `CostEntry.date?: string` is the override (single YYYY-MM-DD).
3. **Effective date.** Override first; else stop arrive to depart; else a leg's from-stop depart date; else none. Whole-trip and Unassigned costs have none unless overridden.
4. **Pure domain module.** New `src/store/tripRoute.ts` owns `normalizeStops`, `normalizeCostLinks`, `resolveCostLocation`, `getEffectiveCostDate` and `getRouteWarnings`.
   - `normalizeStops(raw)` returns `[]` for non-arrays, drops malformed entries or empty labels, dedupes ids, clamps text, drops invalid dates, truncates to `MAX_STOPS`, and rebuilds objects in fixed key order, omitting absent keys.
   - `normalizeCostLinks(costs, stops)` removes null, malformed or dangling `location` and invalid or null `date`. It keeps the same object reference when nothing changes.
   - `resolveCostLocation` treats dangling references as Unassigned, so every reader tolerates them.
5. **Store.** Actions: `addStop`, `updateStop`, `removeStop`, `reorderStops`, `bulkSetLocation(costIds, location | undefined)`. `removeStop` removes the stop and demotes all referencing costs (including either end of a leg) to Unassigned in one `set`, so it is one undo step. Reordering never changes links. `reorderStops` follows the `reorderCouples` guard pattern but must not drop stops.
6. **Compatibility.** `TripSnapshot.stops?` is optional and the store field is required. There is no schema bump. `normalizePersistedSlot`'s required-field check is unchanged.
   - `sanitizeSnapshot` normalizes costs, then does `delete sanitized.stops` and reassigns the normalized list, so `stops` is always the last key on both sides of the JSON comparison.
   - The rehydrate rewrite adds `stops: []` to stored slots at boot. That is accepted: `savedAt` is unchanged and comparisons stay equal.
   - `loadSnapshot` always sets normalized `stops` and costs, so a stale list can't carry over, and the baseline uses the same values.
   - Persist `merge` normalizes both.
   - Register `stops` in `initialState`, `HistorySnapshot`, `snapshotOf`, `same`, `getSnapshot` and `partialize`.
   - `useTripSaveStatus` selects `state.stops` directly, so the reference stays stable.
   - Stops alone count as unsaved work in `hasUnsavedWork`, because a route is user work.
7. **Excel layout.** `COST_HEADERS` stays unchanged. Add `COST_LINK_HEADERS = ['Where','Date']` and `STOP_HEADERS = ['Stop #','Label','Code','Arrive','Depart']`.
   - Three-sheet: new `Stops` sheet, plus Where and Date as Costs columns 7 and 8.
   - Single-sheet: `Cost Links` block at X:Y (idx 23-24) and `Stops` block at AA:AE (idx 26-30). Column S stays empty. Existing blocks don't move.
   - Cost Links rows align by row with the ledger and may be blank; the parser reads them per cost row.
   - Stops parsing stops at the first empty label.
8. **Excel references.** Where grammar is blank, `Trip`, `Stop N`, `Leg N-M`, case-insensitive. N is the `Stop #` column value, falling back to row ordinal if blank or non-integer. On export it is the 1-based array position, and dangling links export blank.
   - Parsers return `RawStop {key,...}` and raw cost `where` and `dateCell` values through a new raw type.
   - `validateStops` runs before costs and builds key to new id with `nextId()`, with no label dedupe. Duplicate keys warn and only the first maps.
   - Unresolved, same-stop or truncated references degrade to Unassigned with a warning.
   - Dates are written as text. New helper `src/lib/xlsx/dateCell.ts` also accepts Excel serial numbers, for stop and cost dates only.
   - `exportWorkbook` whitelist adds `stops`. No version gating, because `XLSX_SCHEMA_VERSION` is write-only.
9. **Import visibility.** In scope, narrowly: `ImportResult` gains `droppedLinkCount`, and `useImportTrip` shows a translated plural message when it is above 0. Other warnings keep the generic toast.
10. **Airport data.** `scripts/sync-airports.mjs` is run manually with `npm run sync:airports`, with no CI workflow. It fetches `airports.csv` from `davidmegginson/ourairports-data` and writes a committed module, `src/features/trip/airports.generated.ts`, of compact tuples, loaded through dynamic `import()` on first search focus.
    - Filter: IATA matches `^[A-Z]{3}$` and type is large, medium or small airport.
    - Rank: 0 large; 1 medium with scheduled service; 2 other medium; 3 small with scheduled service; 4 other.
    - No remote calls at runtime; search is local.
11. **License gate.** The implementer confirms the license from ourairports.com or the source repository before committing any data. If it can't be confirmed, or gzip size is above 200 KB, it stops and returns `needs-decision`. Fallback if the license fails: no data is committed and search accepts custom text only.
12. **Search.** Accent-insensitive, minimum 2 characters, up to 8 results. Order: exact code, city prefix (derived from municipality with at least one rank 0-1 airport), airports ranked 0-1, other city matches, the rest. Picking an airport saves label = city (or airport name if none) plus code. Picking a city saves label only. Enter on no active option keeps the typed text. Country names use `Intl.DisplayNames` in options only. The combobox follows ForecastTool's markup with `nextActiveIndex` in `allowNone` mode.
13. **Route UI.** New `RouteEditor` sits below `.trip-information-fields` in `RegionSelector`. Rows use dnd-kit `verticalListSortingStrategy`, a grip, and Edit and Delete controls. Edit expands inline with the search input and two DatePickers, and registers a draft via `setDraftDirty`. Deleting a linked stop uses `Modal`; an unlinked stop deletes immediately and undo restores it.
14. **Warnings.** `getRouteWarnings` covers stop outside trip dates, arrive after depart, overlap, and gap between stops. They show as `ToolStatus` info text and never block saving. When trip dates are empty and stops have dates, a "Use route dates" button calls `setTripDates`.
15. **Ledger cells.** Keep 11 columns: no thead, `colSpan` or `nth-child` changes. A location chip sits under the name inside the name cell and opens `AnchoredPopover` with a shared `CostLocationPicker` and date override. In `EditRow`, the picker and date go in a new full-width row below `.edit-grid`.
16. **Picker.** Uses `Select` with encoded options `unassigned`, `trip`, `stop:<id>`, `leg:<a>:<b>`, `custom`. Lists all stops, adjacent legs, any non-adjacent leg already on the cost, then Custom, which reveals From and To Selects.
17. **Last-used default.** Session-only in `CostLedger`, like `defaultEntryCurrency`. Resets on trip identity change, and ignored if its stops no longer exist. New costs start with it.
18. **Filters.** Location (All, Unassigned, Whole trip, each stop, Travel) and Type, in local state above the table. While a filter is active, dragging is disabled, because `reorderCosts` silently drops ids it isn't given. Changing a filter clears selection. The header shows "n of m".
19. **Aggregation.** One pure function, `buildCostBreakdown`, in `src/lib/calculations.ts`. It allocates using `splitCost` amounts (markup included) so it matches group totals.
    - Buckets: each stop (repeats stay separate), each leg, Whole trip, Unassigned, and types with an untyped bucket.
    - It returns `total`, from `getTripTotal(buildSummary(...))`, plus rows, `excludedCostIds`, `missingRateCurrencies` and `unassignedCount`.
    - Rows round with `roundHalfUp`, and the largest row absorbs the residual so rows sum exactly to the total.
    - Missing rates: affected rows and total are `null`.
    - Zero groups: `total` is `null` and the UI prompts to add groups.
    - No markup fields appear in its output.
20. **Open decisions resolved.** No-group costs are excluded, matching group totals, and warned about before printing. Rate date: show "Prepared {date}" always, plus the `updatedAt` from `useTripRates(region)`'s shared query when available. Note when rates are manually set or undated. No new persisted field.
21. **Charts.** No new dependency. Extract a shared `CostShareBar` from the `.dr-bar`/`.dr-legend` pattern and use it in `SlotDetailsDrawer` too. `CostBreakdown` sits in `CostSummary` under the trip total, with a SegmentedControl for location or type. Location colours cycle `COUPLE_COLORS` through `useResolvedTheme`; type uses `COST_ENTRY_TYPES`. The bar has `role="img"` with a summary label, and the legend carries all values as text. Print uses `print-color-adjust: exact`.
22. **Print, no new route.** A lazy-loaded full-screen `TripPrintView` opens from `CostSummary`. This avoids routeTree regeneration, SEO and `TOOLS` work, and the `/trip` unsaved-changes guard, and keeps rate hydration working because `CostSummary` stays mounted. Only the selected mode is rendered.
    - Print CSS hides all other body children, makes the sheet static with visible overflow, and hides controls. If `ModalShell` isn't a direct body child, portal to one.
    - The sheet sets `data-theme="light"` so print uses light tokens.
    - `window.print()` provides Save as PDF.
23. **Client view model.** `buildClientSummary(breakdown, trip)` returns only trip name, dates, route, stop rows, Travel (all legs), General (Whole trip plus Unassigned), group totals, currency and date notes. It has no cost names, cost prices or markup fields, and the client component receives only this object.
24. **Preflight.** Shown on screen only: Unassigned count (included in General), excluded no-group costs, missing rates, rate note. If `total` is null, client printing is disabled and internal printing shows "—".
25. **Mobile tab.** `MobileNav` uses the existing `tabTrip` key with a `MapPin` icon. `party` ids, `data-section` and CSS stay. Remove `tabParty` only if a search shows it unused.

## Phases
### Phase 1: Route data model and persistence
- status: DONE
- depends_on: []
- model: sonnet
- review: own
- review_reason: schema and persistence foundation that every later phase builds on
- goal: Add stops and cost links to the store and saved data with full backward compatibility.
- files: `src/store/types.ts`, `src/store/tripRoute.ts` (new), `src/store/tripRoute.test.ts` (new), `src/store/tripStore.ts`, `src/store/saveSlotStore.ts`, `src/store/useTripSaveStatus.ts`, and their tests; `src/store/types.test.ts` if limits are asserted
- steps: Add types and limits (decisions 1-2). Build `tripRoute.ts` (decisions 3-4, 14). Add store actions (decision 5). Apply decision 6 everywhere listed. Confirm `duplicateCost` keeps links and date. Update any exact-key snapshot tests.
- acceptance: An old slot or autosave with no stops loads unchanged and shows no unsaved changes, including after rehydrate rewrite. Loading a trip without stops clears previous stops. Stops and links survive save, load, persistence, undo, redo and saved copies. `removeStop` is one undo step and deletes no cost. Reorder preserves links. Dangling references resolve to Unassigned. A trip with only stops counts as unsaved work. `SAVE_SLOT_SCHEMA_VERSION` is still 1.
- checks: `npm run typecheck`, `npm run test -- --run`
- result: PASSED. Types, `tripRoute.ts`, store actions and persistence landed with no schema bump. Verifier: typecheck clean, full suite green, old slots and autosaves load unchanged. Minor note acted on in phase 5 (`editCost` now validates links).

### Phase 2: Excel round trip
- status: DONE
- depends_on: [1]
- model: sonnet
- review: own
- review_reason: file-format change with silent data-loss risk
- goal: Carry stops, links and date overrides through both Excel formats.
- files: `src/lib/xlsx/` constants, types, `dateCell.ts` (new), both builders, both parsers, `validate.ts`, `exportWorkbook.ts`, `importWorkbook.ts`, `__tests__/`; `src/components/SaveDataPanel/useImportTrip.ts`; `src/i18n.ts`; locale files
- steps: Implement decisions 7-9. Test repeat labels, every Where form, both formats, serial dates, malformed references and truncation. Test old-layout workbooks built in tests by removing new cells or sheets. Confirm existing fixed-position assertions still pass.
- acceptance: Both formats round trip stops, links and overrides, including London, Paris, London. Old-layout files import as zero stops and Unassigned costs. Existing block positions are unchanged. Bad references degrade to Unassigned and the user sees a translated notice.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`
- result: PASSED. Both Excel formats round-trip stops, links and overrides (including London, Paris, London); old-layout files import as no stops. Verifier: typecheck, tests and `i18n:check` green. The Stops sheet and blocks are written only when a trip has stops.

### Phase 3: Route editor and mobile tab
- status: DONE
- depends_on: [1]
- model: sonnet
- review: batch-1
- goal: Let users manage the route in Trip Information, with custom text entry.
- files: `src/components/RegionSelector/RegionSelector.tsx`, `src/components/RouteEditor/` (new), `src/components/MobileNav/MobileNav.tsx`, `MobileNav.test.tsx`, `src/responsive.test.tsx`, `src/index.css`, `src/i18n.ts`, locale files
- steps: Implement decisions 13, 14 and 25. The input is plain text for now. Add reset on `tripIdentityRevision`. Test add, edit, delete, reorder, limits, confirm-on-linked and warnings.
- acceptance: Users can add, edit, reorder and delete stops by mouse and keyboard at desktop and mobile widths. Date problems warn and never block. Mobile tab reads Trip, or its translation, in all locales. Desktop cards remain separate.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`
- result: PASSED after 2 fix rounds (reviewed with phase 4). Edit draft is dirty only when it differs from the stop, edits are blocked while a draft is dirty, and the add row registers as unsaved work. Mobile tab reads Trip in every locale.

### Phase 4: Airport data and search
- status: DONE
- depends_on: [3]
- model: sonnet
- review: batch-1
- goal: Add local airport and city suggestions while always allowing custom text.
- files: `scripts/sync-airports.mjs` (new), `package.json`, `src/features/trip/airports.generated.ts` (new), `src/features/trip/airportSearch.ts` (new) and test, `src/components/RouteEditor/`, `docs/DATA-SOURCES-AND-APIS.md`, `src/index.css`, `src/i18n.ts`, locale files
- steps: Confirm the license first (decision 11). Build the script and generate the module, adding attribution to the doc. Implement search (decision 12) with lazy loading, and report chunk size.
- acceptance: Searching a city or code shows major airports first. Heliports, closed sites and code-less records are absent. Any typed text can be kept. The data isn't in the main trip chunk. The search makes no remote calls. The license evidence is recorded.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`, `npm run build`
- result: PASSED after 2 fix rounds. OurAirports data confirmed public domain (ourairports.com/data and the repo Unlicense); 8,799 airports, about 153 KB gzipped, in its own lazy chunk. The suggestion list was clipped by its card (fixed with a targeted overflow rule) and major airports now rank first. Some small-airport records have 'Heliport' in their name.

### Phase 5: Where picker and cost dates
- status: DONE
- depends_on: [1, 3]
- model: sonnet
- review: own
- review_reason: core link workflow that filters, breakdowns and summaries depend on
- goal: Let each cost link to the route and override its date.
- files: `src/components/CostLocationPicker/` (new), `src/components/CostRow/CostRow.tsx`, `src/components/EditRow/EditRow.tsx`, `src/components/CostLedger/CostLedger.tsx`, tests, `src/index.css`, `src/i18n.ts`, locale files
- steps: Implement decisions 15-17 and show effective dates. Thread `location` and `date` through the three duplicated save-data types. Test all Where options, custom legs and default behaviour.
- acceptance: Every Where option can be set from row and form. Inherited dates show and can be overridden or cleared. New costs start from the last used location. Ledger column layout and container layouts are unchanged at all widths.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`
- result: PASSED. Where picker and date override on the row chip and in the form; last-used default; `editCost`/`addCost` validate links. The popover portals to `body` because the ledger card is a layout container.

### Phase 6: Bulk Where and ledger filters
- status: DONE
- depends_on: [5]
- model: sonnet
- review: own
- review_reason: filtered reordering can silently delete costs through `reorderCosts`
- goal: Make assignment fast and let users filter the ledger.
- files: `src/components/BulkActionBar/BulkActionBar.tsx`, `src/components/CostLedger/CostLedger.tsx`, `src/components/CostRow/CostRow.tsx`, tests, `src/index.css`, `src/i18n.ts`, locale files
- steps: Add a Where Select and Apply to the bulk bar using `bulkSetLocation`. Add filters per decision 18, including a filtered-empty state.
- acceptance: Selected costs update in one undo step. Filters combine correctly and show "n of m". Dragging is unavailable while filtered, and no cost is lost in any filtered flow.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`
- result: PASSED. Bulk Where is one undo step; filters combine with an 'n of m' count; dragging is disabled while filtered and bulk actions only touch visible selected costs. The bulk bar omits custom from/to legs.

### Phase 7: Cost breakdown calculation
- status: DONE
- depends_on: [1]
- model: sonnet
- review: own
- review_reason: financial logic behind every breakdown, chart and summary
- goal: Produce one reconciled breakdown for all outputs.
- files: `src/lib/calculations.ts`, `src/lib/calculations.test.ts` or a new adjacent test, `src/store/types.ts`
- steps: Implement decisions 19-20. Test multi-currency, residual rounding, overrides, repeat stops, dangling links, no-group costs, zero groups and missing rates.
- acceptance: Location rows and type rows each sum exactly to `getTripTotal`. No-group costs are reported and excluded. Missing rates produce null plus the currency list, never a partial total. Output has no markup fields.
- checks: `npm run typecheck`, `npm run test -- --run`
- result: PASSED. `buildCostBreakdown` reconciles to the cent: 4000 randomized trials found no mismatch for rows, group columns or per-row group splits. Missing rates give null, never a partial total. Residual rounding goes to the largest cell in each group column.

### Phase 8: Breakdown and charts
- status: DONE
- depends_on: [6, 7]
- model: sonnet
- review: batch-2
- goal: Show cost distribution by location and type on the trip page.
- files: `src/components/CostShareBar/` (new), `src/components/CostBreakdown/` (new), `src/components/CostSummary/CostSummary.tsx`, `src/components/SaveDataPanel/SlotDetailsDrawer.tsx`, tests, `src/index.css`, `src/i18n.ts`, locale files
- steps: Implement decision 21, with null and empty states. Keep the drawer's visuals unchanged.
- acceptance: Users can switch between location and type. Values match Phase 7. Works in light and dark, on mobile, and with screen readers through legend text. No chart dependency is added.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`, `npm run build`
- result: PASSED. Location/Type chart with a text legend, shared with the saved-slot drawer (look unchanged). Checked in a browser at desktop and 375px. Later made collapsed by default at the user's request.

### Phase 9: Print and client summaries
- status: DONE
- depends_on: [8]
- model: sonnet
- review: own
- review_reason: client-facing output with a markup confidentiality requirement
- goal: Provide internal and client printable summaries.
- files: `src/components/TripPrintView/` (new), `src/lib/calculations.ts` or `src/features/trip/clientSummary.ts` (new), `src/components/CostSummary/CostSummary.tsx`, tests, `src/index.css`, `src/i18n.ts`, locale files
- steps: Implement decisions 20 and 22-24. The internal sheet shows route, group totals, breakdown, charts and costs by location, labelled internal. Test that the client sheet's DOM contains no cost names, prices or markup values.
- acceptance: Client output has stop, Travel, General and group subtotals only, and reconciles to the total. Unassigned, excluded-cost and missing-rate warnings appear before printing and aren't printed. Client print is disabled with a null total. Only the sheet appears in print output, in light colours.
- checks: `npm run typecheck`, `npm run test -- --run`, `npm run i18n:check`, `npm run build`
- result: PASSED after a fix round. Print rules apply only while the view is open (`html.print-view-open`), the app root is inert meanwhile, the client sheet has no cost names, prices or markup, and wide client tables switch to a landscape page. 3000 randomized trials reconciled stop, Travel, General and group totals.

## Decisions and deviations
- Phases ran sequentially. Translation files and `CostLedger` overlap across most phases, so none ran in parallel.
- The user asked for this plan to be saved to the repository for a fresh session, which replaces the usual session-only plan.
- Branch: the work stayed on `feat/trip-dates`, as the user chose.
- Phase 2: the Stops sheet (three-sheet) and the Cost Links and Stops blocks (single-sheet) are written only when there is content, which keeps existing sheet-name assertions valid.
- Phase 4: the license gate passed (public domain), so airport data was committed.
- Phase 7: the residual is absorbed per group column, so both the location rows and the group totals reconcile; rows also carry per-group amounts for the client summary.
- Phase 9: `buildClientSummary` takes a third `notes` argument. The client sheet omits the internal 'rates set manually' and 'rates undated' notes; they stay in the screen-only preflight and the internal sheet. The prepared date is the UTC day, and a rates date later than it is not printed.
- Review round: `/code-review` produced ten findings, all fixed (last-used default overwritten by unrelated edits, no-op bulk Where creating an undo step, stale airport code after picking a city, prepared/rates date mismatch, global date-picker query in the Where popover, store/features importing from components, duplicated location validation and date formatters, per-row recomputation, stale selection after filtering, and confidentiality tests that ignored the real page). Layering is now clean: nothing in `src/store`, `src/lib` or `src/features/trip` imports from `src/components`.
- Added after the original scope, at the user's request: Where and Date share a row in the cost form; the cost date calendar marks the trip start, end and in-range days; the ledger chip is a quiet sub-label under the name, icon-only for Unassigned, with no layout shift on hover; the toggle spacing was fixed in the breakdown and print view; the Cost breakdown section is collapsed by default; and the saved-slot ticket shows the route (first stop, arc with a dot per stop in between, last stop) when a trip has two or more stops, falling back to the currency pair otherwise.

## Risks and open questions
- The multi-region / extra-currencies plan will change `TripSnapshot`, `saveSlotStore` and Excel. Reconcile it on top of this work.
- A stop with a single cost reveals that cost's marked-up subtotal on the client sheet. This follows from the chosen subtotal view and is covered by a test that documents it.
- Single-sheet Cost Links rely on row alignment, so sorting only the ledger in Excel would misalign links.
- A saved-slot ticket for a trip with exactly one stop still shows the currency pair, because one stop is not a route. Showing the single destination instead is an open product decision.
- Not checked visually: the browser's real print preview and Save as PDF (including the landscape page for more than four groups), dark theme for the new UI, and routes with four or more stops or long city names on the ticket.
- Excel labels and import warning strings stay in English, as before; only the dropped-link notice is translated.

## Repository notes from planning

These notes were gathered during planning, before implementation. Line numbers were recorded on 2026-11-06 at commit `6403b69` and are now out of date; they are kept as background only.

### Store and persistence
- A new trip-level field must be registered in `src/store/tripStore.ts`: `initialState` (L127), `HistorySnapshot` (L145), `snapshotOf` (L158), `same` (L171), `getSnapshot` (L500), `loadSnapshot` (L517, including the baseline at L530), persist `merge` (L567) and `partialize` (L587). `resetTrip` picks the field up from `initialState`.
- `sameArray` reads `a.length`, so an undefined list crashes it.
- `loadSnapshot` spreads the snapshot, so an old snapshot without `stops` would keep the previous trip's list unless it is set explicitly.
- Each `set` is one undo step. `removeCouple` (L275) is the precedent for cleaning up references.
- `editCost` is a generic spread, so new optional cost fields work, but passing `undefined` explicitly overwrites a value.
- `reorderCosts` (L434) silently drops any cost not in the id list.
- `saveCopyToSlot` uses `structuredClone`, so stop ids stay valid in copies.
- `snapshotsEqual` in `src/store/saveSlotStore.ts` (L74) uses `JSON.stringify`, so it depends on key order and key presence. Per-cost `null` and missing are not equal.
- `migrateSlot` (L184) returns `null` on a schema version mismatch, and `computeSlotDetails` reports the slot as unavailable. Don't bump the version.
- `normalizePersistedSlot` (L112) drops slots missing required fields, so don't add new fields to that check. It runs on every rehydrate and writes slots back to storage.
- `src/store/useTripSaveStatus.ts` (L25) builds a snapshot field by field inside `useShallow`. Don't create `?? []` inline there.

### Excel (`src/lib/xlsx/`)
- `exportWorkbook.ts` (L18) selects fields explicitly, so new fields are dropped unless added.
- `validate.ts` returns an explicit object, always regenerates ids with `nextId()`, and `validateCosts` (L204) keeps only known fields.
- Couples resolve by lowercase name. Files contain no ids.
- Three-sheet: Summary is read by label and scanning stops at `Exchange Rates`. Costs are read by position and stop at the first empty name, so trailing columns are safe. An extra sheet is safe.
- Single-sheet: everything is read by fixed position, and each block stops at its first empty first-column cell. Blocks are Party D, NPT I, Costs L-R, Exchange T-V. Only the first sheet is parsed, so new data must stay in the `Trip` sheet.
- Existing tests assert fixed positions: `aoa[0][3]`, `[8]`, `[11]`, `[19]`.
- `XLSX_SCHEMA_VERSION` is written but never read.
- `XLSX.read` has no `cellDates`, so a real date cell arrives as a serial number.
- `useImportTrip.ts` shows a generic warning toast and discards the individual warning strings.
- No fixture files exist. Build old-layout workbooks in tests, and use the `{arrayBuffer} as File` pattern from `importWorkbook.test.ts`.

### Totals and rates
- `getCostWithMarkup` applies `markupOverride ?? globalMarkup`. Group totals include markup.
- `splitCost` returns an empty map for subset or individual costs with no valid group, so the cost vanishes from group totals. `removeCouple` can leave individual costs in this state.
- `buildSummary` gives a `null` `grandTotal` when a needed rate is missing. `getTripTotal` is `null` for an empty list or any null total.
- Conversion is `amount * rateToUSD(source) / rateToUSD(target)`.
- Rates are hydrated only while `CostSummary` is mounted (effect at L37). `ExchangeRate` has no timestamp. `updatedAt` and `fetchedAt` exist only on the query response.

### UI
- `App.tsx` sections are `party`, `costs` and `summary`. `MobileNav.tsx` re-declares the tab type and ids. Tabs show at 767px and below.
- The Trip Information card is `src/components/RegionSelector/RegionSelector.tsx`, rendered inside `GroupSetup` (L231). Its date flow blocks the store write on invalid drafts, which route warnings must not copy.
- `tabTrip` already exists in all catalogs. Tests asserting the literal `Party`: `MobileNav.test.tsx` and `src/responsive.test.tsx`.
- Reorder template: `GroupSetup.tsx` L188-325, using dnd-kit with `PointerSensor`, `KeyboardSensor` and `arrayMove`.
- Ledger: 11 columns with `colSpan={11}` and `td:nth-child` container CSS at `src/index.css` L3660-3860. Any new `td` breaks this, which is why decision 15 keeps the chip inside the name cell. Selection has no select-all.
- Combobox template: `src/features/forecast/ForecastTool.tsx` L540-670. `nextActiveIndex` is in `src/components/Popover/listNavigation.ts`.
- Chart template: `SlotDetailsDrawer.tsx` L105-130 and `slotDetails.ts` L87-100.
- `Modal`, `ModalShell`, `AnchoredPopover`, `ToolStatus`, `SegmentedControl`, `Select`, `DatePicker` and `useToastStore` are the primitives to reuse. `SectionArt` holds card marks.
- Group colours need `useResolvedTheme()` passed to `getColorThemeValue`.
- All CSS is in `src/index.css`. There is no `@media print` yet.
- `scripts/sync-forecast-events.mjs` is the model for a generate-and-commit data script. Its generated module lives in `src/`.
- `npm run i18n:check` isn't part of the pre-push hook, so run it explicitly.
- A new route would need `routeTree.gen.ts` regeneration, whose process is unconfirmed, and touches SEO and the `/trip` guard. Decision 22 avoids all of this.
