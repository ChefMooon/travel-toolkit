---
name: trip-split-cent-allocation
type: orc-plan
status: APPROVED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: none
dispatch: none
created: 2026-12-15
phases: 0/1
size: M
files: 5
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

<!-- run-log-end -->
