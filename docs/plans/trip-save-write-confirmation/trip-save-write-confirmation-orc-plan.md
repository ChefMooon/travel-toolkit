---
name: trip-save-write-confirmation
type: orc-plan
status: APPROVED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: none
dispatch: none
created: 2026-12-15
phases: 0/2
size: L
files: 17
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

# Plan: trip-save-write-confirmation

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Confirm explicit slot writes before reporting success or replacing active work. This supports locally held data and the current portability strategy.

### Overview

Size L · 2 phases · 17 files · 0 parallel_safe · longest chain P1 → P2 · high risk because save-dependent continuations replace active work.

### P1 · Return a confirmed result from explicit saves

- Depends on none. Effort heavy because the storage result crosses the Zustand persistence boundary. Parallel safe no.
- Own `src/store/persist/{rawStorage,versionedStorage,types}.ts`, `src/store/persist/{rawStorage,versionedStorage}.test.ts`, `src/store/saveSlotStore{,.test}.ts`, `docs/ARCHITECTURE.md`, and the callers and tests listed in P2 for the result-shape migration. Land the result-shape change and caller adaptations together so P1 typechecks and existing action tests still pass.
- Expose a typed result distinguishing verified equality or write success, blocked storage, I/O failure, and action validation failure. Prepare the candidate slot state and write before publishing it. Avoid a second unverified middleware write. Keep old storage, slots, dirty baseline, metadata and undo intact on failure. No envelope version change.
- Test empty and occupied slots, old and current envelopes, simulated quota/security errors, blocked keys, no-op equality, and retry. Run `npm test -- --run src/store/persist src/store/saveSlotStore.test.ts src/store/slotUndo.test.ts src/store/syncReadiness.acceptance.test.ts`.
- Docs update Persistence and Storage.

### P2 · Gate feedback and continuations

- Depends on P1. Effort medium. Parallel safe no. UI yes. P2 adds feedback assertions and path coverage on top of P1's compatible caller changes.
- Own `src/components/SaveDataPanel/{saveActions.ts,saveActions.test.ts,SaveDataPanel.tsx,SaveDataPanel.test.tsx}`, `src/components/Topbar/Topbar{,.test}.tsx`, `src/store/slotUndo.ts`, `docs/DESIGN.md`, and `CHANGELOG.md`. Audit every direct caller, including TripToolbar and copy. Run the existing toolbar and undo tests for ripple effects.
- Use the existing localized save-failure feedback and distinguish a failed write from success in save, quick save, copy and armed save-before-replace. An already-saved shortcut must rely on verified durable equality. Confirm no success toast, undo action, clean baseline, reset or load continuation on failure. Preserve explicit discard.
- Run `npm test -- --run src/components/SaveDataPanel src/components/Topbar src/components/TripToolbar src/store/slotUndo.test.ts`. Inject an actual storage-adapter failure through the UI and verify retry.
- Docs update DESIGN save failure and the undated changelog.

Use the existing broken-storage feedback, but omit copy that suggests refreshing while the only current copy is in memory. After a failed save, clear any armed continuation that could later fire for a different save attempt. Test that intentional retry of the original operation runs the continuation once and only after a confirmed write.

### UI spec and acceptance

Reuse the existing assertive toast, focus, tokens and placement. Keep the panel and inputs available after failure. Validate keyboard retry and 320 px and desktop in both themes, with controls anchored and unobscured. Avoid new overlays, motion and decorative alerts.

### Risks, assumptions and scope

Proposal for coordinator review is to retain the existing panel and toast pattern. A blocked or exhausted browser storage profile is an owner check for save-before-new-trip and retry. Working-trip autosave and cross-tab conflicts belong to the stale-write draft. ADR candidates none.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run capture:readme-screenshots`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

<!-- run-log-end -->
