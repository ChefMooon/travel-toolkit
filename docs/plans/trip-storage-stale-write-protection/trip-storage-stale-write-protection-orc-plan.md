---
name: trip-storage-stale-write-protection
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: codex gpt-6.1-terra (P2, P3)
dispatch: ctx_8e6ad04f4d54
created: 2026-12-15
phases: 3/3
size: L
files: 29
plan_time: n/a
plan_usage: n/a
review: fixed
reviewer: antigravity/gemini-4-hydrogen
review_rounds: 0
findings: 0
fixed: 0
dropped: 0
fix_cats: {}
fix_roots: {}
---

# Plan: trip-storage-stale-write-protection

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Protect the working trip and saved slots against silent intervening writes by participating tabs. Aligns with local data ownership and sits outside the named strategy bets.

### Overview

Size L · 3 phases · 29 files · 0 parallel_safe · longest chain P1 → P2 → P3 · high risk because all protected writes require cross-tab coordination.

### P1 · Coordinate protected writes

- Depends on [save-write confirmation](../trip-save-write-confirmation/trip-save-write-confirmation-orc-plan.md). Parallel safe no. Effort heavy because the persistence path changes from synchronous writes to coordinated asynchronous writes for two keys.
- Own `src/store/persist/{versionedStorage,createPersistedStore,types}.ts`, `src/store/persist/{versionedStorage,createPersistedStore}.test.ts`, `src/store/{tripStore,saveSlotStore,slotUndo}.ts`, their three tests, and `docs/ARCHITECTURE.md`.
- Keep the asynchronous API isolated and tested in P1 until caller integration can ship together. P2 owns activating it with all protected store and UI callers migrated in the same phase, including any P1 files needed for the cutover.
- Within an exclusive same-origin Web Lock per storage key, compare current raw bytes to that tab's last confirmed hydrated or written bytes, then write or remove. Serialize attempts and advance expected state only after confirmation. Cover initial missing-key migration, migration write-back, reset/clear, undo and direct Zustand writes before enabling protection. Read and quarantine newer envelopes before any mutation to the primary key. Keep the existing envelope.
- When an explicit save waits for a lock, bind its completion to the captured snapshot and action intent. Edits during the wait stay dirty. If trip identity or snapshot changes, confirmation of the earlier snapshot cannot clear newer edits or trigger reset/load. Undo must recheck its expected slot state inside the write path and only update visible slot state after confirmation.
- Keep asynchronous failures observable and keep the existing hydration completion contract. Test initial hydration while a lock is held and after a read failure or rejected request. Treat visibility or storage events as notifications only.
- Verify old/current envelopes, two coordinator instances, simultaneous requests, queues after rejection, no-ops and newer versions. Run `npm test -- --run src/store/persist src/store/tripStore.test.ts src/store/saveSlotStore.test.ts src/store/slotUndo.test.ts src/store/persistedData.characterization.test.ts src/store/syncReadiness.acceptance.test.ts`.
- Docs update Persistence and Storage.

### P2 · Keep conflicted work available

- Depends on P1. Parallel safe no. Effort medium. UI yes.
- Own `src/components/SaveDataPanel/{saveActions.ts,saveActions.test.ts,SaveDataPanel.tsx,SaveDataPanel.test.tsx}`, `src/components/Topbar/Topbar{,.test}.tsx`, `src/i18n.ts`, `src/i18n/locales/{fr-CA,fr-FR,es-ES,es-MX}.ts`, `docs/DESIGN.md` and `CHANGELOG.md`. Reuse the localized failure presentation from the dependency and add specific recovery wording for conflicts and unavailable coordination.
- Also own `src/routes/__root.tsx` and `src/routes/unsavedChangesGuard.test.tsx` for pending, failed and conflicted durability states. Preserve the existing route warning, and verify (using the current guard or a targeted extension) that pending writes cannot be reported as durable on navigation, reload or close. Do not rely on starting an asynchronous write at unload. Serialize shared root edits with the analytics draft.
- Preserve local work for export before reload. When Web Locks are unavailable or a lock request fails, protect both working-trip and save-slot data by rejecting writes and pointing the user to the existing workbook export flow. Keep failed writes dirty, block save-dependent continuations, and deduplicate repeated conflict notifications. Retrying cannot silently replace the expected baseline. Audit clear, move/swap, label rename and trip-name rename in SaveDataPanel alongside save, copy and undo. No success message or dependent active-trip rename may precede confirmation. Test that export remains usable, protected envelopes remain unchanged, and rejected autosave or a pending slot write cannot masquerade as durable.
- Run `npm test -- --run src/components/SaveDataPanel src/components/Topbar src/components/TripToolbar src/store/slotUndo.test.ts src/routes/unsavedChangesGuard.test.tsx`. Verify copy, undo, active autosave and save-before-new-trip conflict paths.
- Docs update DESIGN save feedback and the undated changelog.

### P3 · Verify participating browsers

- Depends on P2. Parallel safe no. Effort medium. Own new `scripts/verify-trip-storage-tabs.mjs` and `docs/data-sync-readiness.md`.
- Start `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`, then execute `node scripts/verify-trip-storage-tabs.mjs` against that origin. Follow the existing verification scripts for browser launch and record the actual browser and secure context. Provision Playwright Chromium, Firefox and WebKit with `npx playwright install chromium firefox webkit` when missing. Use two pages in the same browser context, exercise both protected keys, and assert raw storage, retained edits, feedback, and no destructive continuation. Exercise a newer envelope, an unavailable API, and a rejected lock request. WebKit automation does not substitute for testing a supported Safari/iOS device.
- Docs update synchronization readiness with protected keys, recovery, and the old-client limit.

### UI spec, risks and decisions

Reuse assertive toast and existing keyboard/focus, styling, layer and reduced-motion behavior. Check light and dark at 320 px and desktop. Avoid new overlays or automatic reload/overwrite. Browser verification remains pending. Older already-open builds can still overwrite because they do not participate. No cloud syncing or automatic merges. No ADR phase proposed. Cost-groups-help documents the older-tab limitation and owns disclosure migration separately.

**Owner decision (2026-12-15).** Require Web Locks for protected writes. Where coordination is unavailable, preserve the in-memory trip and offer workbook export as the recovery path before reload. Protected writes have no unlocked fallback. The recovery path uses the existing workbook exporter and does not depend on the schema 3 plan. Verify plain HTTP deployment contexts separately from local loopback and production HTTPS. [Web Locks API availability](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run capture:readme-screenshots`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

### 2. Implementer started (2026-12-16)

- Codex gpt-6.1-terra medium (requested = effective pending), dispatch ctx_05ba2a681496, pre-start probe codex session 15%, weekly 46%. Owner rule: no astra.
- Run per phase (one commit per verified phase); P1 first, includes the extra acceptance item (rehydrate after failed read).

### 3. P1 done and committed c514aff (2026-12-16)

- Codex terra (Luna subagents) implemented; Hydrogen review fixes-needed (F1-F4: rehydrate conflict reporting, needsHydration, weak failed-read test, pending counters), fixed by Codex, Hydrogen re-review clean. Extra acceptance: failed read blocks writes; explicit retry recovers when no edits preceded; edits made after a failed read stay blocked as sticky conflict (never overwritten), P2 owns recovery UX. Full suite 1699 pass + one load-flaky blog-navigation timeout (passed alone).
- Codex session 15% -> 54%.

### 4. Stopped at owner request (2026-12-16)

- P2 started and its uncommitted edits reverted by explicit path; Codex dispatch ctx_67836c30dfd9 stopped. Resume at P2.

### 5. Resumed, status in progress (2026-12-16)

- Owner approval "Resume." (Gina item 474). Fresh Codex gpt-6.1-terra medium dispatch for P2 then P3; Hydrogen reviews. Pre-start probe codex session 0%, weekly 53%. No Astra.

### 6. P2 implementer started (2026-12-16)

- Codex gpt-6.1-terra medium, dispatch ctx_656974e06418 (fresh). P2 only; P3 follows after review and commit.

### 7. P2 report: partial (2026-12-16)

- Codex terra + luna_phase_2 implemented P2 (SaveDataPanel, Topbar, TripToolbar, root guard, i18n x4, DESIGN, CHANGELOG). Focused 249 pass, typecheck, i18n:check, build pass; full suite 45 failures in 6 files (tripStore migration/quarantine among them). Sent fix round 1 to same dispatch. Extra files touched: vitest.setup.ts, src/store/persist/durability.ts.

### 8. P2 fix round 1 done; Hydrogen review started (2026-12-16)

- Fix round: legacy sync saveToSlot bypass migrated (my answer: plan requires all callers migrated, no unlocked fallback); tripStore, persistedData.characterization, saveSlotStore tests fixed. Full suite 160 files / 1707 pass, typecheck, i18n:check, build, diff --check pass; no lint script. Deviations: vitest.setup.ts (fake Web Locks), src/store/persist/durability.ts.
- Reviewer: antigravity gemini-4-hydrogen, dispatch ctx_4b2fbb65db79. Codex usage after P2: session 81%, weekly 65%.

### 9. P2 review round 1: Hydrogen fixes-needed (2026-12-16)

- Reviewer antigravity gemini-4-hydrogen (ctx_4b2fbb65db79). Typecheck, i18n:check, focused 249 pass. Findings: F1 editSlotStateCoordinated unchanged() always false after setState; F2 clear/move/rename-trip miss mapped reason; F3 continuation/New Trip reset after cancel during lock wait; F4 no recovery for failed hydrate read plus duplicate toast; F5 (minor) sync verifySavedSlot and unused sync mutators; F6 (minor) weak guard/quarantine tests. extra files vitest.setup.ts and durability.ts judged justified. All six sent to the same Codex dispatch (fix round 2 of P2 overall).

### 10. Codex usage limit hit mid-P2 (2026-12-16)

- Codex hit its session limit while applying the six review fixes (dispatch ctx_019d632c65a4); Orca auto-continues it at 22:31Z (5:31 PM local). P2 is uncommitted (not a committed boundary), so the owner fallback (stop at a committed boundary, switch to a Hydrogen implementer reviewed by Claude Sonnet) does not apply cleanly. Asked coordinator.

### 11. Model change: Codex stopped, Hydrogen implementer (2026-12-16)

- Coordinator chose the standing fallback (Codex out of allowance). Codex dispatch ctx_019d632c65a4 stopped so its 5:31 PM auto-continue cannot touch the tree. P2 model split: Codex terra + luna (implementation and fix round 1), Hydrogen (F1-F6 and remainder, dispatch ctx_210899ad4548, no effort passed). P3 model: Hydrogen unless the owner confirms Codex. Review: Claude Sonnet read-only (orc-phase-verifier).

### 12. Hydrogen P2 fixes done; stopped by owner Codex-only rule (2026-12-16)

- Hydrogen implementer (ctx_210899ad4548) reported F1-F6 fixed: typecheck, i18n:check, git diff --check, build, full suite 160 files / 1734 pass. Sonnet read-only review was started and stopped before a verdict, so P2 is NOT verified or reviewed.
- Owner rule: only Codex implements; Hydrogen and Sonnet review read-only. Parked, not committed: the whole uncommitted P2 tree saved as a patch at C:\Users\justi\.claude\parked-patches\travel-38-p2\p2-tracked.patch (37 tracked files; git apply to restore) plus durability.ts beside it, then reverted by applying the patch in reverse. Tree is back at 0347056.
- Resume point: P2 (Codex, from 5:31 PM). Restore the patch (git apply the patch and copy durability.ts to src/store/persist/durability.ts) or restart P2 clean; then run the read-only review, commit P2, then P3. The F1-F6 fixes in the patch were written by Hydrogen, so Codex should re-verify them.

### 13. Resumed by worker task_e8cf672f7ba2: Codex P2 started (2026-12-16)

- Plan rechecked against code: no conflict (P1 c514aff present, parked patch applies cleanly at HEAD). Codex gpt-6.1-terra medium, dispatch ctx_8e6ad04f4d54, pre-start probe codex session 0%, weekly 68%. Starting point: parked patch plus durability.ts, treated as untrusted; Codex re-verifies F1-F6 and all P2 criteria. Reviewer: antigravity gemini-4-hydrogen read-only.

### 14. P2 done and committed 37cb94f (2026-12-16)

- Codex terra (Luna subagents), start from parked patch plus durability.ts, then verified independently. Codex rounds: initial (partial, weak F4 dedup test), fix 1 (dedup tests), fix 2 (six Hydrogen findings F1 hydration message mapping, F2 saveSlots localConflict blocking retry, F3 stale quickSave continuation, F4 rename invalidateSaveRetry, F5 SaveSplitButton generation check, F6 ARCHITECTURE.md). Hydrogen review 1 fixes-needed (ctx_a0c318ab03a2), re-review clean (ctx_02cbf30e3300). Checks: full suite 161 files / 1744 pass, typecheck, i18n:check (812 messages), git diff --check, build (re-run by me) pass; focused 272 pass. Extra files beyond plan ownership: vitest.setup.ts, durability.ts, tripStore.hydrationFailure.test.ts, store and TripToolbar files, ARCHITECTURE.md. Manual browser/light-dark/320px checks and capture:readme-screenshots not run (pending).
- Codex session usage 0% at start of this resume.

### 15. P3 sent to Codex (2026-12-16)

- Same Codex dispatch chain, P3 only.

### 16. P3 done and committed 9ae42b9 (2026-12-16)

- Codex terra (Luna) wrote scripts/verify-trip-storage-tabs.mjs and docs/data-sync-readiness.md. Hydrogen review 1 fixes-needed (1 major: saveSlots reset undetectable, 4 minor), fix round 1; re-review fixes-needed (continuation branch expectation per scenario, toast ids), fix round 2; re-review 2 clean (ctx_1345f24a19da). Matrix: 24 scenarios pass on Chromium 159, Firefox 159, WebKit 27.2 (loopback secure context); negative controls fail as intended; typecheck, node --check, git diff --check pass. Commit SHA in the worker report. Pending manual: non-loopback plain HTTP, real Safari/iOS, light/dark and 320 px visual checks, capture:readme-screenshots.

### 17. Run complete (2026-12-16)

- P1 c514aff, P2 37cb94f, P3 9ae42b9. Plan file edit left uncommitted for the coordinator.

<!-- run-log-end -->
