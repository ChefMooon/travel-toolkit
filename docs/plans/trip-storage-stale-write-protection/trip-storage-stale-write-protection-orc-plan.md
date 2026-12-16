---
name: trip-storage-stale-write-protection
type: orc-plan
status: STOPPED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: codex gpt-6.1-terra
dispatch: ctx_05ba2a681496
created: 2026-12-15
phases: 1/3
size: L
files: 29
plan_time: n/a
plan_usage: n/a
review: none
reviewer: n/a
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

<!-- run-log-end -->
