---
name: v1-6-1-patch
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_0b7ba31dd3fa
created: 2026-12-03
phases: 7/7
size: M
files: 16
plan_time: 1m56s
plan_usage: n/a
---

# Plan: v1-6-1-patch

## Plan (approved)

Nothing was reproduced or run for this plan. Anything not confirmed from the code is marked "unverified". Two wording clean-ups were made by the coordinator after review (P1 file ownership, P3 step 5); nothing else changed.

### Summary

Two parts. (1) Mobile Trip Cost add and edit: a likely iOS focus-zoom cause is already visible in the CSS, and the horizontal overflow still needs a reproduction. (2) Check that an exported workbook re-imports with the same trip data and that browser Save as PDF of the print view is not clipped. Each part is reproduce and record first, then fix only what is confirmed. If a workflow already passes, a short report records that.

Alignment: aligned (bug fix). VISION.md and STRATEGY.md were not read, per the brief; no conflict seen.

### Grounding

**Architecture and conventions**
- docs/ARCHITECTURE.md describes Trip Cost as `src/App.tsx` with `CostLedger`, `GroupSetup` and `CostSummary`, calculations in `src/lib/calculations.ts`.
- Vite, TanStack Router, Zustand, `lucide-react`. No backend. Branch `dev`.

**Add and edit UI**
- Both the add row and edit row render through `src/components/EditRow/EditRow.tsx`, opened from `CostLedger.tsx` (`isAdding`, ~line 504).
- Uses `<tr className="edit-row"><td colSpan={11}><div className="edit-grid">`.
- Involved: `NumericInput`, `CostLocationPicker`, `DatePicker`, `SplitAssignmentModal`, `SegmentedControl` (`segmented-field`).

**Suspected focus-zoom cause (strong lead)**
- `.ef-inp` is 13px in `src/index.css` (~line 4354), 12px at 767px and below (~4366), 11px at 479px and below (~4373).
- `.ef-select` is 13px; `.shared-select.ef-select` is 13px (line 7363).
- iOS Safari zooms on focus when a text input is under 16px.
- The repo already applies the 16px fix to the top bar only (`.trip-pill-text`, `input.markup-num`, ~lines 932-935). The edit row has no such fix.
- `NumericInput` field size (`.numeric-input-field`, base rule ~line 4661) and `DatePicker` input size are unverified.

**Suspected overflow causes (unverified, needs reproduction)**
- `.edit-grid` uses `grid-template-columns: 1fr` at 767px and below. A bare `1fr` is `minmax(auto, 1fr)`, so min-content children can force the grid wider than the viewport. Desktop columns: `minmax(0,1fr) 88px 100px auto auto`.
- `.cost-where--inline .date-picker` has a fixed `width: 210px`.
- `.segmented-field`, `.markup-row`, `.subset-picks` are other candidates.
- The ledger uses a container query (`cost-ledger`) with a row-to-card layout at 700px and below; `edit-row` and `add-row` first cells go `display:block` (~line 3768).

**Workbook code**
- `src/lib/xlsx/`: `exportWorkbook.ts`, `importWorkbook.ts`, single-sheet and three-sheet builders and parsers, `validate.ts`.
- Existing tests in `src/lib/xlsx/__tests__/` already cover round trips: `metaRoundTrip.test.ts`, `stopsLinks.test.ts`, `extraCurrencies.test.ts`, `importWorkbook.test.ts`.
- v1.6.0 added stops, links, extra currencies, location, date, type and meta; a regression is most likely a v1.6.0 field not written or not read back.
- `exportWorkbook` writes `tripId`, `tripName`, `globalMarkup`, `couples`, `nonPayingTravellers`, `costs`, `stops`, `extraCurrencies`, `exchangeRates`, `region`, `targetCurrency`, trip dates and `meta`.
- UI entry points: `SaveDataPanel/ExportPopover.tsx`, `useImportTrip.ts`, `ImportExportSettingsModal`.

**Print code**
- `src/components/TripPrintView/` (`TripPrintView.tsx`, `InternalSheet.tsx`, `ClientSheet.tsx`, `printLock.ts`), printing through `window.print()`.
- CSS: `.print-*`, `.ps-*` and `@media print` at the end of `src/index.css` (~lines 7930-8030).
- Risk points: `@page wide { size: landscape }` applied via `page: wide` only on `.ps-wide` (the `page` property is unsupported in some browsers; Safari support unverified); `.ps-many` uses 7.5px type; `html.print-view-open body > *:not(.print-view-bd)` hides everything else; `.ps-scroll` becomes `overflow: visible`; `.ps-loc` has `break-inside: avoid`.
- `TripPrintView.test.tsx` has a CSS assertion reading `src/index.css` (~line 324); any print CSS edit may break its regex.

**Tooling**
- `playwright` is a devDependency; `scripts/capture-readme-screenshots.mjs` is a working pattern (Vite on a free port, `chromium.launch({channel:'msedge'})`, external requests blocked).
- Whether the WebKit browser is installed is unverified. Installing it writes outside the repo and needs the owner's say-so.
- Existing CSS-reading tests: `SlotDetailsDrawer.test.tsx` (~line 174) and `TripPrintView.test.tsx`.

**Recording results**
- docs/reports/ already holds dated reports. A "no regression found" outcome has a natural home there; CHANGELOG stays user-facing.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Reproduce and diagnose mobile add and edit, recorded in a report (ui: yes) | 2 | 6 | yes | medium | S |
| P2 | Fix confirmed mobile issues, with CSS guard tests and DESIGN.md (ui: yes) | 3-5 | 7 | no | medium | M |
| P3 | Reproduce workbook round trip and record the result | 1 | 5 | yes | low | S |
| P4 | Fix confirmed workbook regressions (conditional) | 0-4 | 4 | no | medium | S |
| P5 | Reproduce print view in print media and record the result (ui: yes) | 1 | 6 | yes | medium | S |
| P6 | Fix confirmed print regressions (conditional, ui: yes) | 2-3 | 5 | no | medium | S |
| P7 | Changelog, docs, final report, full validation | 4 | 5 | no | low | S |

Size M · 7 phases · 16 files · 3 parallel_safe (P1, P3, P5) · longest chain P1 → P2 → P6 → P7 (P3 → P4 runs beside it) · risk medium (overflow and print findings are unknown until reproduced; print and iOS checks need manual confirmation).

Size comes from P2 being M. 7 phases alone would be L by the rubric, but P4 and P6 are conditional, so the realistic size is M. `src/index.css` is touched by P2 and P6, so P6 depends on P2.

### Design decisions

1. **Reproduce, then fix.** Each area gets a diagnose phase ending in a recorded result; a fix phase runs only if a defect is confirmed, so a phase can conclude "already passes".
2. **Recording place.** One report, `docs/reports/2026-12-03-v1-6-1-mobile-cost-workbook-print-verification-report.md`, following existing dated reports; CHANGELOG stays user-facing. The plan Run log gets a one-line pointer.
3. **Scripted checks, no new dependency.** Existing devDependency `playwright`; scripts `scripts/verify-mobile-trip-cost.mjs` and `scripts/verify-trip-print.mjs` follow the `capture-readme-screenshots.mjs` pattern. Manual diagnostics, not part of `npm test`. No npm script entries.
4. **Permanent regression guards in vitest.** Where a fix is made, add a deterministic test: CSS-reading test for the 16px floor on edit-row controls at touch widths; data round-trip tests for workbook fixes. jsdom cannot measure layout, so real overflow proof stays in the Playwright script.
5. **iOS zoom fix.** `font-size: 16px` on edit-row controls only at narrow viewport or coarse input (`.ef-inp`, `.ef-select`, `.shared-select.ef-select`, and `NumericInput`/`DatePicker` text inputs inside the edit row). Do not add `maximum-scale` or `user-scalable=no`; viewport meta in `index.html` unchanged. Precedent: lines 932-935.
6. **Overflow fix**, in order of preference, for the cause that reproduces: `grid-template-columns: minmax(0, 1fr)` on `.edit-grid` at 767px and below; `min-width: 0` on grid and flex children; replace the fixed `210px` date-picker width with `min(210px, 100%)`; let rows wrap. Never `overflow-x: hidden` on the page.
7. **Calculations untouched.** No change to `src/lib/calculations.ts` or stores; each phase lists a test proving it. No persisted store shape change, so no version bump or migrate.
8. **"Same data" definition.** Compare the export schema's data (costs, groups, stops, links, extra currencies, rates, meta). Appearance is not exported. Fields intentionally re-created on import (ids, `meta` revision) are tolerated only if a test or `validate.ts` shows it is by design (unverified); list them in the report.
9. **No new strings expected.** Any new visible string goes through `t()` and `npm run i18n:check` runs.

#### UI spec (fix to existing UI)

- **Source:** `docs/DESIGN.md` (section 6 Responsive, 8.6 Cost Ledger, 8.9.1 Shared controls, 9 Accessibility, 13 patterns). Responsive web app; single `src/index.css` with CSS variables, no utility framework. The guide changes only for the documented behavior fix (P2 docs line).
- **Tokens and theme:** reuse `--border-2`, `--bg-2`, `--text`, `--text-3`, `--focus`, `--c3`. No new colors. Light and dark unchanged.
- **Components:** reuse `EditRow`, `NumericInput`, `Select`, `SegmentedControl`, `DatePicker`, `CostLocationPicker`. Icons `lucide-react`, tooltip the shared `Tooltip`. No icon button changes, no new components.
- **Layout and sizes:** breakpoints stay at 479, 767 and 700 (ledger), container query stays. Minimum verification width 320 px (proposed, not from user), typical 390 px. No horizontal scroll on the document or edit row at those widths. Controls keep the 44px minimum touch height.
- **States:** focus keeps the existing coral ring (`--focus`). Focusing an input must not change layout or zoom the page.
- **Interaction:** keyboard path and focus order unchanged (name, currency, amount, split, type, location, date, markup, save, cancel). Modal and popover behavior unchanged.
- **Accessibility:** WCAG 2.2 AA; viewport zoom stays enabled; 16px does not reduce contrast.
- **Content:** no copy changes expected.
- **Avoid:** no side-tab accent borders, gradient text or neon gradients, glassmorphism, nested cards, emoji as icons, decorative glows or heavy rounding. No exceptions needed.

### Phases

#### P1: Reproduce mobile add and edit (ui: yes)

- depends_on: none. parallel_safe: yes. effort: medium. Size S.
- **Files owned:** `scripts/verify-mobile-trip-cost.mjs` (new); `docs/reports/2026-12-03-v1-6-1-mobile-cost-workbook-print-verification-report.md` (new; P1 creates it with a "Mobile Trip Cost" section). P3 and P5 record their results in the plan Run log and P7 appends them to the report.
- **Steps:**
  1. Write the script. It starts Vite as in `capture-readme-screenshots.mjs` and opens `/trip` at 320, 360 and 390 px wide with `isMobile: true`, `hasTouch: true`, 3x scale factor.
  2. Seed a trip with at least 2 groups and a few costs (localStorage seeding or the UI, whichever is simpler after reading `tripStore.ts`).
  3. Open the add row and the edit row for an existing cost. Measure `document.documentElement.scrollWidth > clientWidth`, and for the edit row every control's `getBoundingClientRect().right > innerWidth`. Print offending selectors.
  4. For every focusable text control in the add and edit row, record the computed `font-size`. Under 16px is a candidate for iOS focus zoom.
  5. Run in Chromium (`channel: 'msedge'`). If WebKit is installed also try `webkit` and report it. Install nothing.
  6. Create the report with a "Mobile Trip Cost" section: viewports, overflowing elements, sub-16px controls, browsers used. State plainly if iOS Safari was not available. Playwright WebKit is not real iOS Safari and does not prove the zoom behavior either way.
- **Acceptance (proposed, not from user):** script runs at 320, 360 and 390 px; report states per add and edit whether overflow reproduced, with the element; report lists sub-16px controls; no source file changed.
- **UI check:** run the script; screenshots of each state at 360 px saved to the scratchpad, not the repo.
- **Checks:** `node scripts/verify-mobile-trip-cost.mjs`.
- **docs:** none.

#### P2: Fix confirmed mobile issues (ui: yes)

- depends_on: P1. parallel_safe: no. effort: medium. Size M.
- **Files owned:** `src/index.css` (edit-row, `.ef-*`, `.cost-where--inline` rules; `NumericInput` and `DatePicker` rules only if P1 lists them); `docs/DESIGN.md` (section 8.6 and version history row); new CSS guard test `src/components/EditRow/EditRow.css.test.ts`; `scripts/verify-mobile-trip-cost.mjs` (extended to assert); possibly `src/components/EditRow/EditRow.tsx` if the fix needs markup (for example `inputMode="decimal"` on the amount input; confirm it is not already set).
- **Ripple tests:** `EditRow.test.tsx`, `CostLedger.test.tsx`, `CostRow.test.tsx`, `responsive.test.tsx` (mocks `CostLedger`). No test asserting the 11px/12px sizes was found; run these to confirm.
- **Steps:**
  1. Read the P1 results. If nothing reproduced, skip the fix, record "already passes", and stop.
  2. For each confirmed sub-16px control, add a rule scoped to `@media (max-width: 767px)` or `@media (pointer: coarse)` setting `font-size: 16px`. Replace the 12px and 11px `.ef-inp` overrides with 16px at narrow widths.
  3. For each confirmed overflow, apply the minimal fix from design decision 6.
  4. Confirm the amount input uses a numeric keyboard (`inputMode`); if not, add it. Do not change parsing or calculation.
  5. Extend the script to exit non-zero on any overflow or sub-16px control in the add and edit rows at 320, 360 and 390 px. Rerun and paste results into the report.
  6. Add the CSS guard test: parse `src/index.css` and assert no `font-size` under 16px on `.ef-inp` or `.ef-select` inside a `max-width: 767px` block (same reading approach as `TripPrintView.test.tsx`).
  7. Add an assertion that a cost added through `EditRow` produces the same `Cost` object as before (calculation preserved).
- **Acceptance (proposed, not from user):** focusing any add or edit control at 390 px does not change `visualViewport.scale` in Chromium touch emulation (a proxy only); no document or edit-row horizontal overflow at 320, 360 and 390 px in light and dark; computed font size of every edit-row text control is at least 16px at 767px and below; desktop (1280 px) edit-row computed styles unchanged; `calculations.test` and edit-row save tests pass unchanged; UI: tokens only, no hard-coded colors, Avoid patterns absent, keyboard path unchanged, visible focus ring kept.
- **UI check:** run the script at 320 and 390 in light and dark plus a 1280 desktop screenshot compare; if no screenshot tool, mark "visual check not run".
- **Checks:** `npx vitest run src/components/EditRow src/components/CostLedger src/components/CostRow src/responsive.test.tsx` and `node scripts/verify-mobile-trip-cost.mjs`.
- **docs:** `docs/DESIGN.md` section 6 or 8.6 (one line: edit-row controls are at least 16px on narrow and touch widths to avoid iOS focus zoom) and a version history row. `docs/ARCHITECTURE.md` needs no change.

#### P3: Reproduce workbook round trip

- depends_on: none. parallel_safe: yes. effort: low. Size S.
- **Files owned:** `src/lib/xlsx/__tests__/fullRoundTrip.test.ts` (new).
- **Steps:**
  1. Read `types.ts`, `validate.ts`, `singleSheetBuilder.ts`, `threeSheetBuilder.ts` and the existing round-trip tests to avoid duplicating coverage.
  2. Build a rich fixture: multiple couples including one with a custom color or icon (check which fields exist on the group type), non-paying travellers, costs covering shared, subset and individual split, a per-cost markup override, null and non-null `type`, each `location` kind, dates, stops and cost links, extra currencies, an overridden and a fetched rate, target currency, region, trip dates and meta.
  3. For both schemas (`single-sheet`, `three-sheet`): build, write to an array buffer with `XLSX.write`, wrap in a File-like object (as `metaRoundTrip.test.ts` does), run `importWorkbook`, and compare.
  4. Compare with `toEqual` after normalizing only documented, intentional differences. Also compare computed totals from `src/lib/calculations.ts` on the original and imported snapshot.
  5. If it passes, keep it as a permanent guard and record "already passes" in the Run log. If it fails, record the differing field paths and leave the test as a normal failing test; P4 makes it green.
- **Acceptance (proposed, not from user):** one test per schema covers every trip data field; the Run log states pass or fail with field paths. The browser download path (`XLSX.writeFile`) is not covered (jsdom); the manual check covers it.
- **Checks:** `npx vitest run src/lib/xlsx`.
- **docs:** none.

#### P4: Fix confirmed workbook regressions (conditional)

- depends_on: P3. parallel_safe: no. effort: medium. Size S.
- **Files owned:** only the builder, parser or `validate.ts` file P3 implicates (up to 4), plus the matching `__tests__` file.
- **Steps:** (1) if P3 passed, skip and record. (2) For each failing field, fix the builder, parser or validator so the value is written and read back. (3) If a fix changes the on-disk workbook layout, keep old files importable: bump `XLSX_SCHEMA_VERSION` only if the layout changes and add a legacy-file import test. Stop and ask if a layout change is needed, since it would affect users' existing exports. (4) Rerun the old tests unchanged.
- **Ripple tests:** all `src/lib/xlsx/__tests__/*`, `SaveDataPanel.test.tsx`, `TripToolbar.test.tsx`.
- **Acceptance:** P3's test passes; existing xlsx tests pass unchanged; workbooks exported by v1.6.0 still import (proposed, not from user).
- **Checks:** `npx vitest run src/lib/xlsx src/components/SaveDataPanel src/components/TripToolbar`.
- **docs:** CHANGELOG entry added in P7. If the layout changed, add a note to `docs/data-sync-readiness.md`.

#### P5: Reproduce print view in print media (ui: yes)

- depends_on: none. parallel_safe: yes. effort: medium. Size S.
- **Files owned:** `scripts/verify-trip-print.mjs` (new). Results go in the Run log; P7 appends them to the report.
- **Steps:**
  1. Open `/trip` with a seeded trip. Cases: 2 groups, 5 groups (triggers `.ps-wide`), 9 or more groups (`.ps-many`), many costs across several locations, long trip, long group and cost names, a client sheet, and one with missing rates.
  2. Open the print view, then `page.emulateMedia({ media: 'print' })` for Internal and Client modes.
  3. In print media assert nothing other than `.print-view-bd` is displayed, `.print-hide` is hidden, and no element's `getBoundingClientRect().right` exceeds the printable width (use `page.pdf({ format: 'A4' })` and the landscape case).
  4. Generate PDFs with `page.pdf()` (Chromium only) into the scratchpad. Count pages and confirm every group name, cost name, grand total, footnote and rates note appears. Prefer the DOM check (text in `document.body.innerText` under print media and not clipped by `overflow`) over PDF text extraction, which needs a library.
  5. Check clipping: for each table, `scrollWidth > clientWidth` under print media means clipped. For `.ps-wide` check `page: wide` landscape is honored by comparing `page.pdf({ preferCSSPageSize: true })` page dimensions.
  6. Report findings to the Run log. State Chromium-only and that Safari and Firefox print pipelines were not tested.
- **Acceptance (proposed, not from user):** the script reports pass or fail per case; outcome and cases recorded; no source file changed.
- **UI check:** PDFs rendered to PNG if a tool is available, else "visual check not run".
- **Checks:** `node scripts/verify-trip-print.mjs`.
- **docs:** none.

#### P6: Fix confirmed print regressions (conditional, ui: yes)

- depends_on: P2 and P5. parallel_safe: no. effort: medium. Size S.
- **Files owned:** `src/index.css` (print and `.ps-*` rules only); `src/components/TripPrintView/TripPrintView.test.tsx` (CSS assertion near line 324); possibly `InternalSheet.tsx` or `ClientSheet.tsx`.
- **Steps:** (1) if P5 passed, skip and record. (2) Fix each confirmed clipping or omission minimally inside `@media print`: `min-width: 0`, `overflow: visible`, `table-layout`, `break-inside`, `thead { display: table-header-group }` for repeated headers, and a landscape `@page` fallback if `page: wide` is unsupported (check browser support first; unverified). (3) Update the existing CSS test and add a guard for the new rule. (4) Rerun P5. (5) Keep screen styles unchanged.
- **Ripple tests:** `TripPrintView.test.tsx` (CSS assertion), `SlotDetailsDrawer.test.tsx` (reads the same CSS file).
- **Acceptance:** P5 passes with no clipped table and no omitted content in either mode for all seeded cases; screen view unchanged; calculations untouched; Avoid patterns absent.
- **UI check:** same as P5 plus a screen screenshot compare of the dialog at 900 px.
- **Checks:** `npx vitest run src/components/TripPrintView src/components/SaveDataPanel` and `node scripts/verify-trip-print.mjs`.
- **docs:** a short note in `docs/DESIGN.md` (print view section if one exists, else section 13) only if print behavior changed.

#### P7: Changelog, report, and full validation

- depends_on: P2, P4, P6. parallel_safe: no. effort: low. Size S.
- **Files owned:** `CHANGELOG.md`, `docs/reports/2026-12-03-v1-6-1-mobile-cost-workbook-print-verification-report.md`, `docs/DESIGN.md` (only if not already updated), `docs/ARCHITECTURE.md` (only if a module boundary changed; none expected).
- **Steps:**
  1. Add an Unreleased entry (Keep a Changelog, `### Fixed`), one line per confirmed fix in user terms. Nothing for areas that already passed. No version or date; do not edit `package.json`.
  2. Finish the report: mobile, workbook and print sections, each with the result (reproduced and fixed, or already passes), viewports, browsers and tools used, and limits (no iOS Safari, no real printer, Chromium only if so).
  3. Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run build`.
  4. If a visible UI change was made, run `npm run capture:readme-screenshots` and check the diff. Do not commit.
  5. Check `git status` for changes outside scope.
- **Acceptance:** all commands pass; the report and the changelog agree.
- **docs:** as above.

### Acceptance criteria (overall, proposed, not from user)

1. **Mobile add and edit.** At 320, 360 and 390 px wide no horizontal overflow on the document or edit row, in light and dark. Every text control in the add and edit row computes to at least 16px at 767px and below. Cost totals and splits equal the values before the change.
2. **Workbook.** For both schemas, export then import returns equal trip data for every exported field, shown by an automated test. Result recorded either way.
3. **PDF.** Under print emulation, Internal and Client sheets have no clipped table and no omitted content for the seeded cases. Result recorded either way.
4. **Records.** The report states what was reproduced, fixed, or already passed, and the limits of each check (device and browser).
5. **No regressions.** No change to calculations, stores, export formats or the Cloudflare saved data work.

### Checks (overall)

```
npm run typecheck
npm test -- --run
npm run i18n:check
npm run build
node scripts/verify-mobile-trip-cost.mjs
node scripts/verify-trip-print.mjs
npm run capture:readme-screenshots   (only after a visible UI change)
```

Run the full vitest suite once, in P7. Phases run only their focused tests.

### Manual checks (owner)

Never counted in phase acceptance.

1. **iOS Safari focus zoom.** On an iPhone, open the deployed site or `npm run dev -- --host` over the local network, then `/trip`. Tap "Add cost", then tap each field in turn (name, amount, currency, date, location, markup). Expected: no zoom on focus, no sideways scroll. Repeat for Edit on an existing cost, in portrait and landscape. Note the iOS version. A worker cannot run this; Playwright WebKit is not a substitute.
2. **Phone overflow.** On the same phone, open the add row and edit row and swipe left and right. The page must not scroll horizontally.
3. **Real Save as PDF.** On desktop Chrome and Edge, then Safari if available: open the Print view, choose Internal then Client, click Print summary, choose "Save as PDF", paper A4 and Letter, margins Default. Check no table column is cut off at the right edge, no group, cost, total or note is missing, and the page count is sensible. Repeat with more than 4 groups (landscape expected) and more than 8 groups.
4. **Real workbook round trip.** Export a real trip (each schema) in the browser, start a new trip, import the file, and compare totals and entries visually. Excel and Google Sheets opening the file is optional.

### Risks and open questions

- The overflow may be caused by something the code reading did not suggest; P1 is built to find it, and a fix may touch more files than planned.
- CSS guard tests are string-based and can be brittle; keep them narrow.
- Playwright `page.pdf` is Chromium only, and WebKit may not be installed.
- `page: wide` (named pages) support in Safari and Firefox print is unverified. If a defect shows there, the fix is a choice between landscape for all wide trips or a smaller scale.
- Open: should the permanent record live in the CHANGELOG instead of a report? The plan chose a report because verification detail does not belong in release notes.
- Open: should the Playwright scripts become npm scripts or a CI step? Proposed no, to keep the patch small.

### ADR candidates

None. All changes are reversible CSS, test and doc changes.

### Assumptions to confirm

- **Narrow-only 16px.** Mobile edit-row inputs may grow from 11-12px to 16px at narrow widths. Alternative `maximum-scale=1` rejected because it blocks user zoom.
- **Minimum viewport 320 px.** Alternative 360 px.
- **Workbook "same data".** Ids and `meta.revision` or `updatedAt` may legitimately differ on re-import; appearance settings are not data. Alternative: strict equality including meta.
- **Print scope.** Chromium print emulation plus manual Save as PDF counts as the verification. Safari and Firefox automation is not feasible.
- **Report location.** `docs/reports/`, not the CHANGELOG.
- **Fix visibility.** Changelog lines only for confirmed fixes.

### Out of scope / do not touch

New export formats; v1.7.0 Cloudflare saved data; `src/lib/calculations.ts` and stores (no shape change, no `createPersistedStore` version bump); `package.json` version and lockfile; `VISION.md` and `STRATEGY.md`; generated files (`routeTree.gen.ts`, `airports.generated.ts`, `forecastEvents.ts`, `public/brand/*.png`); commits and pushes (branch stays `dev`); installing browsers or any new dependency.

## Run log

### 1. Planned (2026-12-03)
- Planner: sonnet/medium (native Plan subagent), plan_time 1m56s, plan_usage n/a (probe not run). No scouts.

### 2. Implementer started (2026-12-03)
Requested codex gpt-6.1-terra medium (user's own pick). Pre-start usage: codex session 3%, weekly 12%. Dispatch ctx_0b7ba31dd3fa.

### 3. Implementer report (2026-12-03)
STATUS done. All 7 phases (P4 and P6 skipped as already passing). Files: src/index.css, EditRow.tsx, EditRow.test.tsx, EditRow.css.test.ts, fullRoundTrip.test.ts, two verify scripts, DESIGN.md, CHANGELOG.md, docs/reports/2026-12-03-...report.md, .scratch/ artifacts. Checks: mobile and print scripts, focused tests, typecheck, i18n, build, screenshots, full suite 1631 tests pass; lint not configured. Open: manual checks pending (iOS Safari, real Save as PDF, workbook round trip on real files); WebKit unavailable, Safari/Firefox print untested.
cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=47m45s usage=+23% session, +5% weekly

### 4. Review (2026-12-03)
Reviewer: claude sonnet/medium subagent (orc-phase-verifier), read-only. Verdict: partial. Reran typecheck and focused tests (24 pass). Findings: (1) major: CHANGELOG.md:63 entry sits in the released 1.6.0 section; move to an Unreleased/1.6.1 section. (2) minor: .scratch/ is untracked and not gitignored; add to .gitignore or delete before any commit. (3) minor: CSS guard test covers only .ef-inp/.ef-select. Fixes not applied: apply_fixes gate is manual and awaits the owner.
cost: stage=review harness=claude model=sonnet/medium time=58s usage=n/a

### 5. Fixes round 1 (2026-12-03)
Owner approved all three findings. Sent to the same Codex implementer (dispatch ctx_3bbaca6c2f87). Result: done. (1) Changelog entry moved to a new top `## [1.6.1] - Unreleased` section (the file already had a misplaced pre-existing `## [Unreleased]` below 1.5.1; left untouched, flagged to the owner). (2) `.scratch/` added to .gitignore; 11 screenshots the report references copied to docs/reports/images/2026-12-03-v1-6-1/ (about 1.4 MB) and the report links updated. (3) CSS guard test now asserts 16px minimum for all nine mobile edit-row selectors. Checks: typecheck, focused tests (EditRow 22, fullRoundTrip 2), i18n:check, build all pass; lint not configured. Not re-reviewed.
cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 6. Closed (2026-12-11)
Marked COMPLETED at the owner's request (relayed by Gina): done means built and committed. Committed (0575280), review fixes applied, 1.6.1 prepared (e82a69b).
Open checks, carried to the release: Manual checks under "Manual checks (owner)": iOS Safari focus zoom and phone overflow, real Save as PDF, workbook round trip on real files. Safari and Firefox print are untested.

<!-- run-log-end -->
