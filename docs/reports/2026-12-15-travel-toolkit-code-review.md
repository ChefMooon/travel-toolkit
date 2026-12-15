# Travel Toolkit code review

Reviewed local `main` at `46d1911`, two commits ahead of `origin/main`. The initial working tree contained two untracked reports under `docs/plans/power-hour/`. The review used the current application, the project instructions, Vision, Strategy, Architecture, active and archived plans, and vault Work Queue item 08 and its Power Hour archive.

## Confirmed findings

| Priority | Finding and impact | Current evidence | Draft |
| --- | --- | --- | --- |
| High | A rejected save-slot write can look successful and allow New Trip or an armed continuation to replace the working trip. Trigger the failure on the slot key while the working-trip key remains writable. | [Storage write](../../src/store/persist/versionedStorage.ts#L135), [slot result](../../src/store/saveSlotStore.ts#L447), [save action](../../src/components/SaveDataPanel/saveActions.ts#L140), [armed continuation](../../src/components/SaveDataPanel/SaveDataPanel.tsx#L257), [New Trip](../../src/components/Topbar/Topbar.tsx#L55). | [Confirm slot writes](../plans/trip-save-write-confirmation/trip-save-write-confirmation-orc-plan.md) |
| High | Two tabs with independently hydrated snapshots can discard one another’s edits. An older open tab can also overwrite a newer envelope it never hydrated. Even edits to different slots replace the same envelope. | [Store hydration](../../src/store/persist/createPersistedStore.ts#L15), [future version check on read](../../src/store/persist/versionedStorage.ts#L81), [ordinary write](../../src/store/persist/versionedStorage.ts#L135). | [Protect against stale writes](../plans/trip-storage-stale-write-protection/trip-storage-stale-write-protection-orc-plan.md) |
| High | Workbook round trips can move cost assignments and non-paying travellers to the wrong group when two groups share a name. On import the second group acquires a suffix and original name references bind to the first group. | [Three-sheet cost references](../../src/lib/xlsx/threeSheetBuilder.ts#L62), [three-sheet parent references](../../src/lib/xlsx/threeSheetBuilder.ts#L105), [single-sheet references](../../src/lib/xlsx/singleSheetBuilder.ts#L141), [import normalization](../../src/lib/xlsx/validate.ts#L217), [parent resolution](../../src/lib/xlsx/validate.ts#L255), [cost resolution](../../src/lib/xlsx/validate.ts#L355). | [Preserve workbook group identity](../plans/workbook-group-identity/workbook-group-identity-orc-plan.md) |
| Medium | A positive cost can produce a negative share. Dividing 0.02 among four groups first rounds each share to 0.01, then the first share absorbs the entire −0.02 remainder. The shares still reconcile, so a sum-only assertion misses the error. | [Split allocation](../../src/lib/calculations.ts#L107), [summary consumer](../../src/lib/calculations.ts#L165), [breakdown consumer](../../src/lib/calculations.ts#L359). | [Allocate split cents](../plans/trip-split-cent-allocation/trip-split-cent-allocation-orc-plan.md) |
| Medium | Forecast rows lose the selected calendar years. January 1 through the next January 1 matches only January 1. A February 28 to March 1 range in a non-leap year can include a baseline February 29. | [Input accepts ordered dates](../../src/features/forecast/ForecastTool.tsx#L607), [month/day filter and rows](../../src/features/forecast/forecastData.ts#L202). | [Forecast climate integrity](../plans/forecast-climate-data-integrity/forecast-climate-data-integrity-orc-plan.md) |
| Medium | A climate metric with no usable observations becomes zero. Summary averaging then treats those fabricated zeroes as observations. Actual zero values are valid measurements. | [Empty average](../../src/features/forecast/forecastData.ts#L37), [sample handling and daily metrics](../../src/features/forecast/forecastData.ts#L180), [summary averaging](../../src/features/forecast/forecastData.ts#L225). | [Forecast climate integrity](../plans/forecast-climate-data-integrity/forecast-climate-data-integrity-orc-plan.md) |
| Medium | Accept analytics, reopen Privacy preferences and reject while the script loads. The effect suppresses its React state update, but the script completion still queues analytics initialization. After a load error the leftover script node also causes later attempts to skip the load. | [Privacy preferences](../../src/components/Footer/Footer.tsx#L31), [effect](../../src/routes/__root.tsx#L114), [script load](../../src/lib/analytics.ts#L22), [initialization](../../src/lib/analytics.ts#L51). | [Honor current analytics consent](../plans/analytics-consent-initialization/analytics-consent-initialization-orc-plan.md) |

## Existing plan overlap and sequence

- Start stale-write work after save-write confirmation. It can reuse the confirmed-write result and failure feedback. An older build already running without the patch cannot participate in a new locking protocol.
- The [cost groups and help draft](../plans/trip-cost-groups-help/trip-cost-groups-help-orc-plan.md) already records downgrade behavior during hydration and the unprotected older-tab limitation. Its disclosure retention, migration, and help remain in that draft.
- The [completed v1.6.1 patch plan](../plans/v1-6-1-patch/v1-6-1-patch-orc-plan.md) verified a full workbook fixture. That fixture did not cover duplicate group names. Existing workbook versioning and legacy readers are relevant to the new draft. JSON portability and PDF export remain outside it.
- The [calculation test plan](../plans/test-plan-calculation.md) documents the first-group remainder rule. Correcting the pathological case requires an explicit allocation contract and matching assertions.
- The [synchronization readiness plan](../archive/plans/sync-ready-persistence/sync-ready-persistence-plan.md) established envelope validation, migration and backup. Backend sync remains deferred.

## Verification

The findings above were independently traced in source. In-process probes exercised the current modules without writing repository fixtures:

- A simulated quota failure left the slot absent from storage while `saveToSlot` returned true and updated memory. The downstream continuation was checked in source.
- Two adapter instances shared mock storage. A stale version 1 write replaced an intervening version 2 envelope and discarded its change. Browser concurrency remains a planned check.
- Both workbook layouts reassigned the child and subset references after two fixture groups were given the same name. This used serialized workbook bytes through the current importer.
- The four-way split produced −0.01, 0.01, 0.01, 0.01. A mocked forecast response returned a single zero-valued row for an anniversary range and a phantom February 29 in a non-leap range.
- The analytics lifecycle was verified in source. No production analytics request or beacon was measured. Live forecast payload frequency and workbook display in external spreadsheet applications remain unverified.

Baseline checks passed. `npm run typecheck`, `npm test -- --run --maxWorkers=2` (1,632 tests in 158 files), `npm run i18n:check` (808 messages per catalog), and `npm run build` (19 prerendered routes). The suite emitted React `act` warnings and Vite reported a chunk-size warning. Brand and README screenshot checks were outside this documentation-only change.

## Owner decisions recorded 2026-12-15

- Where Web Locks are unavailable, block working-trip and save-slot writes, preserve the in-memory trip, and provide workbook export before reload. Stale-write protection follows save-write confirmation and can use the existing workbook exporter independently of schema 3.
- Export schema 3 by default in both workbook layouts. Require a schema 3-capable reader for faithful round trips and reject ambiguous older imports before applying the imported trip. Existing unambiguous older files remain importable.

The owner approved all six plans and this review report on 2026-12-15. Shared documentation, catalog and root-route edits need coordination if implementation phases run concurrently. Browser support, spreadsheet interoperability and forecast provider behavior remain implementation verification checks.

The parent session was configured as `gpt-6.2-sol` at low effort. Three native independent review lanes and their planning follow-ups requested `gpt-6.1-terra`. The collaboration API accepted those requests without exposing effective model or effort telemetry in its responses.
