# v1.6.1 Mobile Cost, Workbook, and Print Verification

## Mobile Trip Cost

**Scope.** Reproduced the add and edit rows at 320, 360, and 390 CSS px in Microsoft Edge via Playwright's `msedge` Chromium channel with mobile emulation, touch enabled, and device scale factor 3. The script seeds two groups and two costs through the Trip Cost store, opens each row through the UI, and records page/row widths, right-edge control overflow, and computed control font sizes.

**Result.** No document horizontal overflow, edit-row horizontal overflow, or control extending beyond the viewport reproduced in either add or edit state at any of the three widths. The sub-16px controls were the same in every add and edit state:

| Add and edit control | Observed computed font size |
| --- | ---: |
| `input.ef-inp` (name) and `input.ef-inp.mono.numeric-input-field` (amount) | 11px |
| `button.shared-select.ef-select` (currency and location), `button.type-trigger-btn`, date input | 13px |
| `button.segmented-option` (split mode) | 12px |
| Numeric stepper buttons, `button.date-picker-info`, `button.date-picker-trigger`, and markup checkbox input | 13.3333px |
| `button.btn-save` and `button.btn-cancel` | 12px |

These measurements are a candidate for iOS focus zoom; Edge emulation does not prove whether iOS Safari zooms.

| Width | State | Page/row overflow | Control right-edge overflow | Sub-16px controls listed above |
| ---: | --- | --- | --- | --- |
| 320 | Add | No / No | None | All |
| 320 | Edit | No / No | None | All |
| 360 | Add | No / No | None | All |
| 360 | Edit | No / No | None | All |
| 390 | Add | No / No | None | All |
| 390 | Edit | No / No | None | All |

Playwright WebKit was attempted without installation, but its executable is not installed (`webkit-2388`). iOS Safari was not available. The 360px add and edit screenshots are available as [360 add](images/2026-12-03-v1-6-1/360-add.png) and [360 edit](images/2026-12-03-v1-6-1/360-edit.png).

Reproduce with `node scripts/verify-mobile-trip-cost.mjs`. No application source files were changed in this phase.

## Mobile Trip Cost Fix (P2)

**Confirmed issue fixed.** At widths up to 767px, the add and edit rows now use a 16px minimum font size for editable and text-bearing controls, including name/amount, currency/location, type and split controls, date, markup label, and save/cancel actions. The 11px and 12px narrow `.ef-inp` overrides were replaced with 16px. Viewport zoom remains enabled. The amount input now explicitly requests the decimal keyboard through `inputMode="decimal"`. No overflow was reproduced in P1, so no overflow-related CSS was changed. Icon-only buttons and the checkbox itself are not text-entry targets and were not enlarged.

**Verification.** The updated script checks add and edit at 320, 360, and 390 CSS px in both light and dark themes. Every measured text control computed to at least 16px; document overflow, edit-row overflow, and controls extending beyond the viewport were absent in all 12 states. At 390px, focusing each eligible input and combobox retained `visualViewport.scale === 1` in Chromium touch emulation (a proxy only). The amount input reported `inputMode: decimal`. At 1280px, computed sizes remained at the desktop values: name 13px, currency 13px, type 13px, split 12px, and date 13px.

Screenshots: 320px [light add](images/2026-12-03-v1-6-1/320-light-add.png), [light edit](images/2026-12-03-v1-6-1/320-light-edit.png), [dark add](images/2026-12-03-v1-6-1/320-dark-add.png), [dark edit](images/2026-12-03-v1-6-1/320-dark-edit.png); 360px [add](images/2026-12-03-v1-6-1/360-add.png), [edit](images/2026-12-03-v1-6-1/360-edit.png); 390px [light add](images/2026-12-03-v1-6-1/390-light-add.png), [light edit](images/2026-12-03-v1-6-1/390-light-edit.png), [dark add](images/2026-12-03-v1-6-1/390-dark-add.png), [dark edit](images/2026-12-03-v1-6-1/390-dark-edit.png); and the 1280px [desktop add row](images/2026-12-03-v1-6-1/1280-desktop-add.png). The 320px light edit, 390px dark edit, and desktop screenshot were visually inspected; the form fit without horizontal overflow and retained the theme and focus ring. The phone's fixed bottom navigation and the development-only TanStack Router widget are visible in full-page mobile screenshots. Playwright WebKit remains unavailable (`webkit-2388`), and iOS Safari was not tested.

**Checks.** `node scripts/verify-mobile-trip-cost.mjs` passed. `npx vitest run src/components/EditRow src/components/CostLedger src/components/CostRow src/responsive.test.tsx --maxWorkers=2` passed: 6 files, 79 tests. This includes the CSS guard, existing `FE-EDT-001` assertion, and a focused full add-cost payload assertion covering the complete editable `CostEntry` fields, unchanged amount, trip location/date, and decimal input mode. `npm run typecheck` passed. `package.json` has no lint script or configured ESLint dependency, so lint was not available. The new mobile rule is confined to `max-width: 767px`; desktop declarations were not changed.

## Workbook Round Trip (P3)

**Result.** Both supported workbook schemas, single-sheet and three-sheet, round-tripped the rich fixture successfully. Exported and imported trip data matched for the schema-covered fields. The test normalizes generated identifiers and rate provenance before comparing; these fields are regenerated by import and therefore are not expected to remain byte-for-byte identical. P4 was skipped because no workbook regression reproduced and no fix was indicated.

**Verification.** `src/lib/xlsx/__tests__/fullRoundTrip.test.ts` passed as part of the XLSX test set: 77 tests passed across the relevant workbook tests (reported by P3). This is a synthetic fixture test, not an export/import check using a real trip in a browser.

## Print View (P5)

**Result.** Seven representative Edge print cases passed in Playwright Chromium print emulation. They covered 2, 5, and 13 groups for Internal and Client views plus an Internal view with missing exchange rates. The 2-group cases used portrait layout; the 5- and 13-group Client cases used landscape. No clipping or unexpected elements outside printable width were reported, and the missing-rate note appeared in the relevant Internal case. P6 was skipped because no print regression reproduced.

**Limits.** The script generated PDF files, but they were not rasterized or visually inspected page by page. This verifies scripted print layout assertions and PDF generation, not the visual output from a real Save as PDF workflow or a physical printer. Safari and Firefox were not tested; the browser was Microsoft Edge using its Chromium channel. The `page: wide` landscape behavior in other browser engines remains unverified.

## Final Validation (P7)

All commands ran sequentially on 2026-12-03 with `NODE_OPTIONS=--max-old-space-size=4096`. Results:

- `npm run typecheck` — passed.
- `npm test -- --run --maxWorkers=2` — passed: 158 test files, 1,631 tests. Existing React `act(...)` and expected diagnostic stderr appeared; no test failed.
- `npm run i18n:check` — passed; parity for fr-CA, fr-FR, es-ES, and es-MX (808 messages).
- `npm run build` — passed, including prerender of 18 routes. Vite emitted the existing large-chunk advisory for a 604.23 kB minified chunk.
- `npm run capture:readme-screenshots` — passed and regenerated `docs/images/home-light.png` (1440x900). The generated image had no tracked diff.

The only changelog item from this verification is the confirmed mobile edit-row usability fix. Workbook and print findings are recorded here because they did not produce confirmed user-facing regressions or fixes. Manual iOS Safari and real Save as PDF checks remain unperformed.
