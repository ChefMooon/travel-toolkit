---
name: self-host-nunito
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: session/n/a
implementer: none
dispatch: none
created: 2026-12-23
phases: 1/1
size: M
files: unknown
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
# Plan: self-host-nunito

## Plan (approved)

## Summary
Self-host Nunito, the main interface font, which is declared but not loaded. Owner approval 2026-12-23: "Nunito and row split, no push yet".

## Phases
### P1. self-host-nunito
- steps:
  1. Before any change, take screenshots of all the screens used in docs/plans/self-hosted-fonts/ (see its Run log and screenshots), at 1280 and 390 wide.
  2. Self-host Nunito the same way as Fraunces and JetBrains Mono, only the weights and styles in use; adding the package and lockfile change is part of this plan.
  3. Remove the now stale fallback marking in docs/design/specimen-content.json, update docs/DESIGN.md if it becomes stale, then npm run build, da build and da verify (0.2.2).
  4. After screenshots of the same screens; compare wrapping and overflow.
- acceptance: Nunito loads from the app origin with no external request; no new overflow; every wrapping or layout difference reported; da verify passes.
- checks: npm run typecheck, npm test -- --run --maxWorkers=2, npm run build, da verify, git diff --check, clean-copy npm ci && npm run build
- parallel_safe: no
- effort hint: medium

## Out of scope
Uncommitted and untracked files that are not this work. No push, merge, deploy, tag or release.

## Run log
### 1. Delegated (2026-12-23)
Brief captured from the handoff by /orc-delegate; no planner. The owner approved the work, so no delegate card was shown.
### 2. Implementation (2026-12-23, sonnet, medium)
**Status:** done, uncommitted on `dev`.

**Changed:** added `@fontsource/nunito` 5.3.1 (OFL-1.1); `src/main.tsx` imports 400, 500, 600, 700, 800 normal (no Nunito italic is in use: every italic rule is Fraunces). The existing `vite.config.ts` rule already keeps font files out of the CSS. `docs/DESIGN.md` typography updated. The resolved `webfonts` decision was removed from `docs/design/specimen-content.json`, `primaryFontLabel` in `docs/design/specimen.config.json` no longer says "not loaded", and the specimen page was rebuilt.

**Size:** `dist` 3,422,480 -> 4,093,930 bytes (+671 kB, all scripts and both formats; a browser downloads only what it needs). CSS 182.58 -> 191.57 kB.

**Origin:** built app on `/`, `/trip`, `/countdown`, `/blog`: every font file came from the app origin; the only external origin was the existing currency API (api.frankfurter.dev).

**Checks:** `npm run typecheck` pass; `npm test -- --run --maxWorkers=2` pass (166 files, 1889 tests); `npm run build` pass; `da build` and `da verify` (0.2.2) pass, 14/14 measured (2 undefined vars, as before); `git diff --check` pass; clean-copy `npm ci && npm run build` pass. No new unit test: imports only, checked in the browser.

**Screenshots:** `docs/plans/self-host-nunito/screenshots/before/` and `after/`, 1280 and 390 px, light theme: the 12 earlier screens plus home, forecast, blog and blog article. Cookie banner and devtools are hidden, unlike the earlier run. The blog-article "before" pair was retaken afterwards with the Nunito files blocked.

**Layout differences** (measured in en, fr-FR and es-ES; screenshots en only). No new page-level horizontal scroll, and no newly clipped element.
- Height: trip page and its modals +9 to +13 px at 1280; print view -12 to -16 px; blog list +41 px; home at 390 +50 px (en); units at 390 +15 px (en); other screens move by under 20 px.
- Trip at 390: the cost name and "Whole trip" chip were already truncated; they overflow 2-4 px more, though the name shows as many or more characters ("Hotel...", "Airpo..."). The "Airport transfer" spill inside its clipped button goes 41 -> 44 px.
- en: "Start Fresh Without Saving" 4 -> 3 lines (390); blog article heading and last paragraph each one line fewer.
- fr-FR: trip help answer 1 -> 2 lines (1280); "Enregistrer et commencer un nouveau voyage" 3 -> 2 (1280) and 5 -> 6 (390); home card title/description lines each one fewer; units intro 2 -> 1 (390); blog article as en.
- es-ES: "Guardar y empezar un viaje nuevo" 5 -> 4 (390); "No guardado en ningun espacio" 2 -> 1 (390); "Conversor de divisas" and "Prevision del destino" headings 2 -> 1 (390); home card titles 2 -> 1; blog article as en.

**Deletions:** only my own `docs/plans/self-host-nunito/scratch/` (scripts, logs, measurements, clean copy).

**Open issues:**
- Some buttons do not inherit the font and still render in Arial: cookie Reject/Accept, the currency source disclosure, and the save panel's Save..., Cancel, Save here, Import, Export. Existing CSS, not changed.
- The fr-FR new-trip modal's three buttons are cramped at 390 (6 lines, 5 before).
- Not screenshotted: slot details drawer, export popover, icon and colour modals, import/export settings, timezone config modal, route editor. fr-CA and es-MX not measured.
- `CHANGELOG.md` not edited (released changes only). README screenshots not recaptured (they overwrite `docs/images/`, outside this brief).

<!-- run-log-end -->
