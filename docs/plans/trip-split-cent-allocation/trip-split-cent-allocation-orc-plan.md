---
name: trip-split-cent-allocation
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: codex gpt-6.1-terra medium
dispatch: ctx_0d83a7d0b948
created: 2026-12-15
phases: 1/1
size: M
files: 5
plan_time: n/a
plan_usage: n/a
review: fixed
reviewer: antigravity/gemini-4-hydrogen
review_rounds: 2
findings: 1
fixed: 1
dropped: 0
fix_cats: {bug: 1}
fix_roots: {edge-case: 1}
---

# Plan: trip-split-cent-allocation

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Prevent a nonnegative rounded cost from allocating negative group shares. This aligns with explainable numbers and sits outside the named strategy bets.

### Overview

Size M · 1 phase · 5 files · 0 parallel_safe · longest chain P1 · medium risk because summaries and print share the calculation.

### P1 · Correct and document the split

- Depends on none. Parallel safe no. Effort medium. Own `src/lib/calculations{,.test}.ts`, `docs/ARCHITECTURE.md`, `docs/plans/test-plan-calculation.md` and `CHANGELOG.md`.
- Preserve the existing half-up result if the first share is nonnegative. If its residual would push it below zero, allocate integer cents by quotient and give one extra cent to each of the first remainder-count eligible groups in existing order. Apply through shared and subset allocation. Preserve individual semantics.
- Require $0.02 across four groups to yield two one-cent and two zero shares. Cover true zero, subset, markup and ordinary residuals. Assert deterministic nonnegative shares and exact reconciliation, then assert downstream summary and breakdown consistency. Run `npm test -- --run src/lib/calculations.test.ts src/components/CostSummary src/components/CostBreakdown src/components/TripPrintView src/components/SaveDataPanel`.
- Docs update rounding and calculation test contract, and the undated changelog.

Run `npm test -- --run src/lib/costBreakdown.test.ts` as a focused ripple check. Assert conservation in cents. The invariant assumes distinct eligible IDs; the workbook identity draft addresses import-created repeated references. Regression fixtures for this plan should verify the allocation rule independently of that import defect.

### Risks and scope

The draft preserves ordinary allocations. The alternative is uniform integer-cent distribution for every split, which could change existing group allocations. Storage, imports and UI presentation are outside scope. ADR and manual owner checks none.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

### 2. Implementer started (2026-12-16)

- Plan rechecked against code (calculations.ts splitCost, ARCHITECTURE Rounding, test-plan-calculation.md, CHANGELOG, component dirs): no conflict.
- Implementer: codex gpt-6.1-terra medium, dispatch ctx_0d83a7d0b948. Reviewer: antigravity gemini-4-hydrogen (read-only). Pre-start usage: codex session 75%, weekly 80%.

### 3. Implemented, reviewed, fixed, committed (2026-12-16)

- Implementer report (ctx_0d83a7d0b948): done; P1 via luna_phase_1; focused 291 tests, costBreakdown 11, typecheck, full suite 1800, build pass. cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=~12m usage=codex session 75%->77%.
- Review round 1 (antigravity gemini-4-hydrogen, ctx_fcfe83d884a8): fixes-needed, F1 minor (negative totals entered the cent fallback). Fixed by the same Codex session (ctx_0b195324c9aa).
- Re-review (fresh hydrogen, ctx_ffc3d75197f9, read-only): clean.
- Coordinator reran after fix: full suite 1801 passed, build pass, git diff --check clean; no docs/images churn.
- Commit 92ba179 on dev (not pushed).

<!-- run-log-end -->
