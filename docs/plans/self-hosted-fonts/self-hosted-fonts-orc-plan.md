---
name: self-hosted-fonts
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
# Plan: self-hosted-fonts

## Plan (approved)

## Summary
Make Fraunces and JetBrains Mono load in Travel Toolkit. design-audit reports both as declared but not loaded. Owner approval 2026-12-23: "Let's add the fonts".

## Overview
| Phase | Files | Steps | parallel_safe | Effort | Size |
|---|---|---|---|---|---|
| P1 | unknown | 5 | no | medium | M |

Overall size: M · 1 phase · risk low to medium (bundle size, precache, page layout)

## Design decisions
- Self-host the fonts (for example @fontsource packages); no external font requests.
- Load only the weights and styles the app uses.

## Phases
### P1. Self-host the two fonts
- depends_on: none
- files: unknown (package.json and lockfile, the font import or CSS, any precache configuration, docs/design-specimen.generated.html)
- steps:
  1. Before any change, take screenshots of the screens that use the two fonts.
  2. Add the fonts, only the weights and styles in use. Adding the dependencies and updating the lockfile is part of this plan.
  3. If the app precaches assets, make sure the fonts work offline.
  4. npm run build, then `da build` and `da verify` (da 0.2.2).
  5. Take after screenshots of the same screens and compare.
- acceptance: both fonts load from the app's own origin with no external font request; `da verify` passes and no longer reports them as not loaded; offline behaviour checked if the app precaches; layout differences on affected screens reported.
- checks: npm run typecheck, npm test -- --run --maxWorkers=2, npm run build, da verify, git diff --check, and a clean-copy `npm ci && npm run build`
- parallel_safe: no
- effort hint: medium

## Out of scope
docs/plans/power-hour/. No push, merge, deploy, tag or release.

## Run log
### 1. Delegated (2026-12-23)
Brief captured from the handoff by /orc-delegate; no planner. The owner approved the work, so no delegate card was shown.
### 2. Implementation (2026-12-23, sonnet, medium)
**Status:** done, uncommitted on `dev`.

**Packages** (both OFL-1.1, font files only, no sub-dependencies): `@fontsource/fraunces` 5.3.2 (700 normal, 700 italic); `@fontsource/jetbrains-mono` 5.3.1 (400, 600, 700, 800 normal). Lockfile gained only these two entries.

**Size:** `dist` 2,669,958 -> 3,422,480 bytes (+752 kB; 30 woff2 + 30 woff across all scripts). CSS 171.18 -> 182.58 kB (gzip 30.08 -> 31.51). A browser downloads only the faces and scripts it needs, about 18-23 kB each for latin woff2. `vite.config.ts` now stops font files being inlined: without that, CSS was 218.68 kB (gzip 57.37).

**Origin and offline:** in the built app the font requests seen (JetBrains Mono, Fraunces 700) went to the app's own origin; no external font request (the only external origin seen was the existing currency API, api.frankfurter.dev). No service worker or precache exists (0 registrations, no caches). Offline after a load: downloaded faces stay, a not-yet-downloaded face fails and falls back, and a reload fails as it did before.

**Checks:**
- `npm run typecheck`: pass.
- `npm test -- --run --maxWorkers=2`: pass, 166 files, 1889 tests. Run before the `vite.config.ts` edit; Vitest uses `vitest.config.ts`, which does not import it.
- `npm run build`: pass.
- `da build`, `da verify` (0.2.2): pass. Fraunces and JetBrains Mono are no longer flagged; "1 declared webfont not loaded" remains for Nunito.
- `git diff --check`: pass.
- Clean copy `npm ci && npm run build`: pass.
- No new unit test: the change is imports and build config, checked in the browser.

**Screenshots:** `docs/plans/self-hosted-fonts/screenshots/before/` and `after/`, 1280 and 390 px, light theme. `split-modal-*` shows the split-type menu; the modal itself is `subset-modal-*`. `subset-modal` and `timezone-clocks` "before" shots were taken afterwards with font files blocked.

**Layout differences:** JetBrains Mono is wider and slightly taller than the fallback. Trip page, its modals and print view at 1280 px grow 22 px (1145 -> 1167, print view 1257 -> 1279). Totals widen about 6 px, saved-slot flight codes 22 px, the mobile edit amount field 206 -> 243 px. The countdown number widens (108 -> 133 px) and Fraunces gives it a ball-topped 4. Fraunces headings look heavier. No new overflow or horizontal scroll found on captured screens.

**Files changed:** `package.json`, `package-lock.json`, `src/main.tsx`, `vite.config.ts` (font inlining off; `__dirname` -> `import.meta.dirname`), `docs/DESIGN.md`, `docs/design/specimen-content.json` (decision now names only Nunito), `docs/design-specimen.generated.html`.

**Deletions:** only my own `docs/plans/self-hosted-fonts/scratch/` and this append helper.

**Open issues:**
- Nunito, the main UI font, is also declared and not loaded. Left out of scope; owner's call.
- Not screenshotted: slot details drawer, export popover, icon and colour choice modals, import/export settings, timezone config modal, route editor.
- `CHANGELOG.md` not edited (released changes only).

### 3. Review fix: stale specimen badges (2026-12-23)
Removed the six `"flag": "fallback"` lines from the Fraunces and JetBrains Mono rows in `docs/design/specimen-content.json` and rebuilt the page. Nunito markings are unchanged (the "Current · system fallback" decision label and "declared, not loaded"). The `import.meta.dirname` change stays. `npm run build`, `da build`, `da verify` and `git diff --check` pass; tests not rerun (specimen content only). Uncommitted.

<!-- run-log-end -->
