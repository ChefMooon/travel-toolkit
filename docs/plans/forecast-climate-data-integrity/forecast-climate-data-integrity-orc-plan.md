---
name: forecast-climate-data-integrity
type: orc-plan
status: APPROVED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: none
dispatch: none
created: 2026-12-15
phases: 0/2
size: L
files: 12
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

# Plan: forecast-climate-data-integrity

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Use actual requested calendar days and display unavailable observations as missing. Aligns with explainable numbers and sits outside the named strategy bets.

### Overview

Size L · 2 phases · 12 files · 0 parallel_safe · longest chain P1 → P2 · medium risk because calendar identity and incomplete data affect both forecast views.

### P1 · Use actual calendar dates

- Depends on none. Parallel safe no. Effort medium. UI yes.
- Own `src/features/forecast/{forecastData.ts,forecastData.test.ts,ForecastTool.tsx,ForecastTool.test.tsx}`, `CHANGELOG.md` and `docs/DESIGN.md`.
- Keep accepted ranges. Count selected UTC calendar dates inclusively and match them to baseline climate by month/day. Fetch a complete baseline calendar span for the existing model, with no trip-specific data added. Preserve independent event matching and query keys. Use full ISO row keys and show years across calendar years. Keep the event month/day formatter and generated data separate.
- Bound work before expanding full ISO rows. Use a bounded page of daily rows and compute whole-range statistics from month/day frequencies, including actual leap days. Measure long-span query/render responsiveness and the complete-baseline provider response before implementing the display change. If the provider rejects the larger request or the bounded design needs a materially different daily UI, return the choice between batching the baseline or setting a localized maximum range before proceeding. Include any added renderer or catalog files in phase ownership.
- Test non-leap February 28 through March 1, real leap days, one day, year boundary, exact anniversary and 13 months, independent repeated-date row expansion and requested-day weighting. Run `npm test -- --run src/features/forecast` and verify existing event rendering.
- Docs update daily date pattern and undated changelog.

### P2 · Preserve missing readings

- Depends on P1. Parallel safe no. Effort heavy because multiple metrics and both display modes rely on numeric types.
- Own the same P1 files plus `src/features/forecast/forecastTypes.ts`, `src/i18n.ts`, and `src/i18n/locales/{fr-CA,fr-FR,es-ES,es-MX}.ts`. UI yes.
- Use nullable metrics and calculate each summary over available days. Keep true zero, handle absent series and absent baseline days, guard conversion before rendering and avoid selecting a rain/snow label without supporting readings.
- Mock all-null and mixed missing/zero/positive observations. Verify table, summary, single-day, high/low and imperial rendering, with no NaN or unit appended to unavailable. Run `npm test -- --run src/features/forecast` and `npm run i18n:check`.
- Docs update forecast unavailable state and undated changelog.

### UI spec, risks and assumptions

Reuse existing responsive rows, semantic disclosure and status, dark and light tokens, localized formatting and accessible unavailable wording. Check at 320 px and desktop, keyboard expansion and correction, no overflow or shifting controls. Avoid new overlays or visuals. Showing years in cross-year ranges is proposed. Provider response and larger payload are unverified. Very long ranges may imply performance work and a later policy choice. Owner check the keyboard and missing state in both themes. No event-range policy, provider replacement or generated data work. ADR none.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run capture:readme-screenshots`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

<!-- run-log-end -->
