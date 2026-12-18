---
name: analytics-consent-initialization
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: claude sonnet medium
dispatch: ctx_b96e33a3fb5c
created: 2026-12-15
phases: 1/1
size: M
files: 4
plan_time: n/a
plan_usage: n/a
review: clean
reviewer: antigravity/gemini-4-hydrogen
review_rounds: 1
findings: 0
fixed: 0
dropped: 0
fix_cats: {}
fix_roots: {}
---

# Plan: analytics-consent-initialization

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Honor current consent at asynchronous load completion and recover from failed script requests. Aligns with the consent requirement and sits outside named strategy bets.

### Overview

Size M · 1 phase · 4 files · 0 parallel_safe · longest chain P1 · medium risk because consent and script lifecycle can interleave.

### P1 · Guard initialization and retry

- Depends on none. Parallel safe no. Effort medium. Own `src/lib/analytics{,.test}.ts`, `src/routes/__root.tsx` and `src/integration.test.tsx`. Docs none.
- Share one in-flight script promise. Remove a failed node and clear its promise; wait for actual load on retry and reuse a successful script. Check live consent immediately before configuring and guard against duplicate configuration by concurrent callers. Preserve route page-view gating.
- The bridge supplies a callback that reads the current consent store at call time. Check it before requesting the script and again after the awaited load, even when another caller started the load. Require explicit authorization at the helper boundary and update the production-mode unit test to provide it. Keep the link between current consent and page-view dispatch explicit.
- Exercise delayed load after acceptance followed by Footer Privacy preferences and rejection, reaccept with an in-flight load, concurrent callers, failure and retry, and loaded reuse. Assert no js/config/page-view enqueue after withdrawal during loading and one initialization after valid acceptance. Mock the script and analytics queue.
- Run `npm test -- --run src/lib/analytics.test.ts src/integration.test.tsx src/components/Footer/Footer.test.tsx src/components/ConsentBanner/ConsentBanner.test.tsx`.

### Risks and scope

Document at the post-load guard that an already initiated script request cannot be unsent. Post-initialization provider shutdown, live tracking calls, consent UI and persisted consent schema are outside this draft. No beacon was observed during review. ADR and owner checks none.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

### 2. Implementer started (2026-12-18)

- Requested claude / sonnet / medium (owner choice via Captain Holt). Pre-start usage: claude session 0%, weekly 88%.

### 3. Implementer report (2026-12-18)

- STATUS done; DELEGATION direct (simple one-phase plan); MODELS sonnet, no subagents.
- FILES: src/lib/analytics.ts, src/lib/analytics.test.ts, src/routes/__root.tsx, src/integration.test.tsx.
- CHECKS: focused 52 pass; full suite 162 files/1825 tests pass; typecheck pass; build pass; git diff --check clean. Fail-without-change proof on the post-load consent check.
- DEVIATIONS none. OPEN none.
- cost: stage=implement harness=claude model=sonnet/medium time=n/a usage=n/a

### 4. Review (2026-12-18)

- Reviewer antigravity gemini-4-hydrogen medium (read-only), dispatch ctx_cd9e54bf280b: VERDICT clean, no findings; focused 52 tests and typecheck pass.
- Coordinator reran: focused 52 pass, typecheck pass, full suite 162 files/1825 tests pass, build pass, git diff --check clean. Committed 9425aea (plan file left uncommitted).
- cost: stage=review harness=antigravity model=gemini-4-hydrogen/medium time=n/a usage=n/a

<!-- run-log-end -->
