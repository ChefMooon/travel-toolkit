---
name: trip-cost-groups-help
type: orc-plan
status: IMPLEMENTING
source_brainstorm: none
planner: gpt-6.1-terra requested
implementer: claude sonnet medium
dispatch: ctx_34036fc6c2aa
created: 2026-12-11
refreshed: 2026-12-15
phases: 1/2
size: M
---

# Plan: trip-cost-groups-help

DRAFT for owner review, based on dev at 8190cf7. Planning only. No implementation is authorized by this draft. Source: Work Queue items 06 and 07 and the 2026-12-11 main draft.

## Plan (draft)

### Summary and alignment

Make each Trip Cost group card collapsible with its grand total visible; open by default and remember each choice on this device. Add a short inline FAQ, not an onboarding flow. These are owner decisions already made. Both serve the vision's accessible trip planning and explainability; preserve access to the underlying calculation and keep trip data local. STRATEGY.md currently lists both as not now, so this draft does not imply a change in release priority or permission to implement; resolve scheduling with the owner before implementation. The prior draft's claim that strategy still reports 1.6.0 is stale: it now says 1.6.1.

### Grounding and dependencies

- `src/components/CostSummary/CostSummary.tsx` maps summaries to `CoupleCard`, then shows trip total and breakdown. `src/components/CoupleCard/CoupleCard.tsx` places `.s-body` and `.s-grand` in separate siblings. `TripPrintView` receives prepared internal and client print data, not the card DOM. Collapse must not change calculations or print data.
- `DisclosureRow` is controlled, makes a heading and toggle with `aria-expanded` and `aria-controls`, and leaves its hidden body mounted with `inert` and `aria-hidden`. Its title is a string and the accessible name; a unique name for duplicate group names needs explicit treatment. `useDisclosure` defaults once at mount. `disclosureStore.ts` currently has three fixed IDs and version 1; validation drops other keys. Scope is device-local.
- `saveSlotStore.ts` deliberately preserves couple and cost IDs when copying a trip. Thus an ID-keyed preference is shared by copies, contrary to the old draft's speculation; two independently created IDs normally differ. Workbook identity's approved schema 3 preserves group IDs in both layouts, while legacy imports need not retain those IDs. A schema 3 round trip can therefore recover preferences on the same device; do not promise this for older workbooks or different devices. Opaque IDs are not necessarily UUIDs, and preferences are not trip or workbook data.
- `TripCostPage` renders toolbar, countdown and `App`; `App` owns the three tab panels and mobile navigation. A FAQ below `App` is outside the main landmark and shows on all tabs; its placement and initial state are recorded below. Existing print data is constructed separately in `CostSummary`; test this invariant.
- English is in `src/i18n.ts`; four locale catalogs are `fr-FR`, `fr-CA`, `es-ES`, `es-MX`. Do not claim translation review or native iOS/PDF verification from automated checks.

### Ordering and storage compatibility

Recommend implementing **after** approved [save confirmation](../trip-save-write-confirmation/trip-save-write-confirmation-orc-plan.md), then [stale-write protection](../trip-storage-stale-write-protection/trip-storage-stale-write-protection-orc-plan.md), and after [workbook group identity](../workbook-group-identity/workbook-group-identity-orc-plan.md), to reduce overlapping persistence, FAQ, localization and documentation changes. Save confirmation precedes stale-write protection by that plan's explicit dependency. There is no intrinsic requirement that this feature precede those plans; do not run conflicting edits concurrently. If built earlier, rebase and reverify migration, persistence APIs, tests and FAQ against the landed plans. If built after, use their final APIs and retain their confirmation and lock contracts; do not retrofit disclosure into protected keys or assume their protections apply. If identity is not yet landed, schema 3 behavior is an approved future contract, not current behavior.

Stale-write protection covers working-trip and save-slot keys only; disclosure is outside its Web Locks protocol and save confirmation. Its v2 migration and 200-entry retention remain this plan's responsibility. Concurrent tabs, including two new tabs, may overwrite each other's disclosure choices. A v1 build that reads a v2 envelope quarantines it and blocks subsequent writes for that storage session; an already-open v1 tab can overwrite v2 without rereading it. The v2 migration does not fix this, nor do the other two plans. Do not claim cross-tab protection. The coordinator accepted this compatibility consequence for these device-local preferences.

### Design and persistence proposal

Use existing `DisclosureRow` for per-group details, keeping the colored header and grand total visible. Preserve `buildSummary`, trip total, print and trip storage. Use a separate details row below the existing header, keeping its buttons independent. Make group names and duplicate-name disambiguation localized, unambiguous and accessible, with no nested interactive buttons. A collapsed body must not expose hidden controls to keyboard focus; focus remains on the toggle. While a transient rate editor is open, disable the group toggle as specified below.

Use the existing `travel-toolkit-ui-state` device-local disclosure store. Version 2 and migration from v1 preserve fixed preferences, with up to 200 most recently changed group choices. An actual value change makes a group newest; the same value does not. Validate on hydration and writes, discard invalid entries, preserve fixed keys, and evict oldest group entries over 200; eviction returns a mounted or remounted group to its default. Use a representation with explicit deterministic ordering for arbitrary opaque IDs; do not rely on JavaScript object property enumeration for arbitrary numeric-like keys. The v2 representation is the ordered group array and separate fixed record specified below. Do not change `V160_VERSIONS` historical data. Verify v1 migration, one-time backup, blocked writes on backup failure, subsequent reload, malformed input and future-version behavior. Do not modify trip schema, save slots, workbook bytes, revision or undo to store view preferences.

### UI spec

Follow `docs/DESIGN.md`, including disclosure, theme, responsive and accessibility conventions; update that guide in the same change. Use existing tokens and DisclosureRow chevron/focus/motion behavior; no new color or hand-drawn control. The group header and grand total remain readable in both states, long names do not obscure controls, and totals and empty states retain their meaning. FAQ is inline and concise, using semantic headings and question/answer markup. Use existing spacing and typography; no modal, decorative new card, or nested disclosure. Ensure navigation and content are reachable without overlap with fixed mobile navigation. At 320 px and desktop in light and dark, require no horizontal overflow, readable content, visible focus and usable targets. Keyboard Tab, Enter and Space must work; hidden fields are inert, heading levels remain meaningful, and duplicate group names have distinct accessible toggle names. Respect reduced motion and existing contrast tokens. All new visible text, aria labels and titles use i18next in English and all four locales; verify parity and placeholders. Translation review remains a separate owner follow-up.

FAQ candidates: split types and non-paying travellers; markup; missing totals and rates; rate source and overrides; local storage and workbook copies; print / Save as PDF. Verify every answer against the final implementation and avoid claiming that all site traffic stays local: exchange-rate lookups use an outside service. No unsupported accuracy, offline or cross-device promises.

### Decisions

The owner delegated these device-local display choices to the coordinator; all five are **DECIDED** for this draft.

1. **DECIDED — v2 format and identity.** Store group preferences in an explicitly ordered array of `{ id, open }` entries, separate from the fixed preferences record. Migrate v1 fixed values intact and start with an empty group array. `saveSlotStore.ts` keeps group IDs in copies, so the original and copy share a group preference on this device.
2. **DECIDED — disclosure.** Put a separate details toggle row below the existing colored header; keep header buttons independent and the grand total visible. Localize its name and disambiguate duplicate group names accessibly.
3. **DECIDED — FAQ.** Place it inline below the page content on every mobile tab, with sufficient bottom clearance above the fixed mobile navigation. It defaults closed and its state is not remembered. Give the FAQ a labelled region and an `h2` heading: `App` has the page `h1`, while its main sections use `h2`. The heading labels the region and its native button toggles the disclosure with Enter or Space; Tab reaches the button and skips its inert hidden content, and focus remains on the toggle. Do not nest a second landmark with the same label inside the region.
4. **DECIDED — rate editor.** Disable the group toggle while the transient `editingCurrency` editor is open; re-enable it once editing ends. Current `CoupleCard` commits a valid positive draft on blur, and `NumericInput` delays blur when `relatedTarget` is absent, so the source and existing focus tests do not establish safe ordering for every pointer or programmatic collapse. Do not assume blur always completes before collapse. The existing overridden-rate input writes on change and is not the transient editor. Test that toggle activation cannot hide an active draft, blur commits a valid value and re-enables the toggle, and keyboard users can leave the editor and then collapse.
5. **DECIDED — older and concurrent tabs.** Accept the documented v2 downgrade and last-writer-wins limitations for device-local preferences; document both in `docs/data-sync-readiness.md`. No cross-tab disclosure protection is supplied by the approved trip storage plans.

### Overview

Keep one plan with two sequential phases: the features share disclosure preferences, design documentation, CSS and five catalogs. Splitting into separate plans would duplicate integration and validation; separate phases still permit review of each feature. Merge the old five phases because manual checks and final validation need no separate implementation phase. Phases are not parallel safe; each file or edit below has one phase owner.

| id | goal | depends on | effort | ui |
|---|---|---|---|---|
| P1 | v2 disclosure migration, bounded group choices and collapsible cards | storage and identity plans recommended above | medium | yes |
| P2 | inline FAQ, shared localization and final documentation | P1 | medium | yes |

### P1 · Remember and collapse group cards

Own `src/store/disclosureStore.ts`, `src/store/disclosureStore.test.ts`, `src/components/CoupleCard/CoupleCard.tsx`, `src/components/CoupleCard/CoupleCard.test.tsx`, `src/components/DisclosureRow/DisclosureRow.tsx`, `src/components/DisclosureRow/DisclosureRow.test.tsx`, `src/components/CostSummary/CostSummary.tsx`, `src/components/CostSummary/CostSummary.test.tsx`, `src/store/syncReadiness.acceptance.test.ts`, and `docs/data-sync-readiness.md`. P1 owns only disclosure-specific additions to `src/index.css`, `src/i18n.ts`, and each of `src/i18n/locales/{fr-FR,fr-CA,es-ES,es-MX}.ts`; P2 later owns separate FAQ-only additions to those files, without editing P1 lines. P1 owns the group disclosure edit to `docs/DESIGN.md`; P2 adds a separate FAQ edit. P1 includes its needed CSS and translations so it typechecks and passes its checks independently. Avoid changes to generic persistence adapters unless approved dependency changes make a narrow integration necessary; request plan amendment if so.

Implement the decided v2 representation, explicit v1 migration and per-group hook; wire cards to it with the agreed accessible interaction. Add a disabled toggle prop to DisclosureRow and test that it blocks activation without changing its existing consumers; use it while the transient editor is open. Document the device-local limit, eviction, copy identity sharing and older-tab/concurrent-tab caveat. Update `src/store/syncReadiness.acceptance.test.ts` to include the disclosure v1-to-v2 migration backup while preserving its historical fixture. Tests must exercise v1 migration and backup, backup failure, old reader encountering v2, reload, invalid entries, fixed keys, 201 distinct groups, change versus unchanged recency, over-limit hydration and mounted eviction. Exercise default open, independent cards, reopen/reload, duplicate names, keyboard and hidden inputs, the disabled toggle and blur behavior specified in Decision 4, unchanged totals and print data. Include a schema 3 same-device ID round trip after that dependency lands and avoid claims for older workbooks. Focused checks: `npm test -- --run src/store/disclosureStore.test.ts src/store/syncReadiness.acceptance.test.ts src/store/persist src/components/CoupleCard src/components/DisclosureRow src/components/CostSummary src/components/TripPrintView`, `npm run typecheck`, and `npm run i18n:check`.

Acceptance: fixed preferences survive migration; no more than 200 valid group choices persist; view changes do not modify trip or saved data; collapsed cards retain names and totals, are keyboard accessible, and do not change totals or print. Failed or blocked persistence must not be represented as durable.

### P2 · FAQ, shared UI and documentation

Own `src/features/trip/TripCostPage.tsx`, `src/features/trip/TripCostPage.test.tsx`, new `src/features/trip/TripCostHelp.tsx` and its test, `src/App.tsx` only if needed for placement, and `CHANGELOG.md` (undated entry). P2 owns FAQ-only additions to `src/index.css`, `src/i18n.ts`, each of `src/i18n/locales/{fr-FR,fr-CA,es-ES,es-MX}.ts`, and `docs/DESIGN.md`, in separate lines from P1 group edits. FAQ state is local and does not add a fixed disclosure ID.

Implement the approved inline position, FAQ state and copy. Verify every answer against the current application, including changes from dependency plans. Translate each key and placeholder in all four locales. Add the FAQ and responsive behavior to DESIGN, alongside P1's group documentation, and an undated changelog entry. Add interaction tests for the labelled region and h2, FAQ reachability on each mobile tab, keyboard toggle, focus and inert content, default closed after remount, mobile-nav clearance, and localized key parity. Focused checks: `npm test -- --run src/features/trip src/components/CoupleCard src/components/CostSummary` and `npm run i18n:check`.

Acceptance: short inline FAQ remains usable on all applicable layouts; its text accurately describes final behavior, and all new strings have the same keys and placeholders across catalogs. `docs/DESIGN.md` reflects both UI changes.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run build`, and `npm run capture:readme-screenshots` after visible UI changes. Inspect generated README captures. Owner manual checks: 320 px and desktop, light and dark, using keyboard and pointer, both group states, long and duplicate names, rate editing, FAQ placement, hidden focus and mobile navigation clearance. Real iOS, real Save as PDF and translation review remain separately pending; screenshots and automated builds do not prove them.

### Out of scope

No backend, cloud sync, trip calculation changes, workbook schema changes, release, deployment, commit, or changes to generated artifacts except the required screenshot command's outputs. No cross-tab preference coordination without a separate approved design.

## Run log

### Refreshed draft (2026-12-15)

Main-only draft reconciled to dev 8190cf7 and review fixes incorporated; not approved or implemented. Requested planner model gpt-6.1-terra, effective runtime model and effort unverified. No tests run during planning.

### Implementer started - P1 only (2026-12-18)

Requested claude/sonnet/medium, dispatch ctx_34036fc6c2aa. Scope P1 only; P2 deferred. Pre-start usage: claude session 6%, weekly 90%.

### Implementer report - P1 (2026-12-18)

STATUS done, DELEGATION direct. Disclosure store v2 (ordered {id,open} groups, cap 200, v1 migrate+backup), useGroupDisclosure hook, DisclosureRow disabled/toggleLabel props, collapsible CoupleCard with duplicate-name ordinals from CostSummary, CSS, i18n in 5 catalogs, docs/DESIGN.md and docs/data-sync-readiness.md. Implementer ran focused tests (17 files, 224 pass), typecheck, i18n:check; fail-first proven by hand. Coordinator reran focused tests, typecheck, i18n:check, git diff --check: all pass. Full suite and build pending.
cost: stage=implement harness=claude model=sonnet/medium time=n/a usage=n/a

### Review round 1 (2026-12-18)

Reviewer antigravity/gemini-4-hydrogen high (dispatch ctx_bdf65eef9793), VERDICT fixes-needed, checks pass. F1 major test: no schema 3 same-device ID round-trip test. F2 major test: no real-CostSummary/print-data invariant on collapse. F3 minor bug: setGroupOpen accepts empty id. F4 minor docs: DESIGN.md toggle-name wording stale, s-details missing from table. All four sent to the implementer (ctx_34036fc6c2aa).
cost: stage=review harness=antigravity model=gemini-4-hydrogen/high time=n/a usage=n/a

### P1 fixes, verification, commit (2026-12-18)

Fix round 1 (F1-F4) done by the implementer (dispatch ctx_9a551ff62591). Coordinator checks: focused tests, typecheck, i18n:check, full suite (162 files, 1856 tests), build, git diff --check all pass. Browser verifier (sonnet, Edge, 320x480 and 1280x800, light and dark): pass; one pre-existing long-unbroken-name clip in .s-head (not touched by the diff). README screenshot capture changed only home page PNGs (no cost cards), restored. P1 committed as e2eda8c. P2 not started.

### Implementer started - P2 only (2026-12-18)

Requested claude/sonnet/medium, dispatch ctx_18f1528e2435. Scope P2 only. Pre-start usage: claude session 21%, weekly 92%.

### Implementer report - P2 (2026-12-18)

STATUS done, DELEGATION direct (sonnet/medium, ctx_18f1528e2435). TripCostHelp FAQ below App, 13 keys x 5 catalogs, CSS, DESIGN.md 13.6, CHANGELOG Unreleased Added.

### Review round 1 - P2 (2026-12-18)

Reviewer antigravity/gemini-4-hydrogen high (ctx_d84a0b751465), fixes-needed. F1 major test: no all-mobile-tab reachability test. F2 minor css: duplicate padding in .trip-cost-help-body. F3 minor test: no toggle type/keyboard assertions. All fixed by the implementer (ctx_a090657ec303): new TripCostHelp.tabs.test.tsx (fail-first proven), padding dropped, type/focus assertions (jsdom cannot prove Enter/Space; browser verifier did).

### P2 verification and commit (2026-12-18)

Coordinator: typecheck, i18n:check, full suite (164 files, 1864 tests), build, git diff --check pass. Browser verifier (sonnet, Edge, 320x480 and 1280x800, light and dark): pass, no defects. Screenshot capture changed only home PNGs; restored. P2 committed as 03d0244.

<!-- run-log-end -->
