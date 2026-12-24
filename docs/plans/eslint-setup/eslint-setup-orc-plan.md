---
name: eslint-setup
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: claude sonnet/medium
dispatch: ctx_7c0412cc1420
created: 2026-12-23
phases: 4/4
size: L
files: 26
plan_time: n/a
plan_usage: approx +8% session, +1% weekly
review: fixed
reviewer: antigravity/gemini-helium
review_rounds: 1
findings: 1
fixed: 1
dropped: 0
fix_cats: {bug: 1}
fix_roots: {plan: 1}
impl_time: 19m
impl_usage: +10% session, +2% weekly
models: [claude/sonnet, claude/haiku]
---

# Plan: eslint-setup

## Plan (approved)

### Summary
Add ESLint 10 (flat config, not type-aware) with typescript-eslint and two eslint-plugin-react-hooks rules, `rules-of-hooks` and `exhaustive-deps`, enforced by `npm run lint` with `--max-warnings 0`.
With this config there are 33 findings today. In a throwaway copy outside the repo, the React fixes below left no react-hooks findings, `tsc -b` passed and 431 focused tests passed. The full test suite and the build were not run.

**Alignment:** aligned, not in current strategy (developer tooling, no conflict with `VISION.md`).

**Revised 2026-12-23 (owner decision):** only the two classic hooks rules are enabled, not the plugin's `recommended` preset with the React Compiler rules.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Install ESLint, add config and script, raise Node floor | 3 | 4 | no | low | M |
| P2 | Fix non-React findings | 11 | 8 | no | low | L |
| P3 | Resolve react-hooks findings | 9 | 4 | no | medium | L |
| P4 | Update docs and run final validation | 3 | 4 | no | low | M |

`Size L · 4 phases · 26 files · 0 parallel_safe · longest chain P1 → P3 → P4 · risk low (the only runtime edits are small changes in three files for dependency warnings, one moved route component and mechanical cleanups)`

### Violation baseline

**Method:** counted in a throwaway copy.
- Git-tracked files (no `.env`) were copied to a new temp directory.
- `npm ci --ignore-scripts` ran there, then the lint packages were installed.
- The directory was deleted afterwards. The repo was not changed.

**Versions:** Node 22.23.1, TypeScript 5.7.3, with the package ranges in P1 (first counted with eslint 10.17.0, @eslint/js 10.0.1, typescript-eslint 8.77.0, eslint-plugin-react-hooks 7.1.1, globals 17.15.1).

**Totals**
- Stock presets (with only the two hooks rules): 183 findings in 94 files.
- Recommended config below: **33 findings in 17 files** (25 errors, 8 warnings).
- Three more `exhaustive-deps` warnings and one `prefer-rest-params` error are hidden by existing disable comments.
- For comparison, the type-checked preset on `src/` alone gave 712 (578 of them in tests).

| rule | recommended config |
|---|---|
| react-hooks/exhaustive-deps (warn) | 8 |
| no-useless-escape | 6 |
| no-useless-assignment | 5 |
| @typescript-eslint/no-unused-vars | 4 |
| @typescript-eslint/no-unused-expressions | 3 |
| no-unused-vars | 2 |
| react-hooks/rules-of-hooks, preserve-caught-error, ban-ts-comment, no-control-regex, prefer-const | 1 each |

**Per file, recommended config**

| file | count and rules |
|---|---|
| scripts/capture-readme-screenshots.mjs | 1 preserve-caught-error |
| scripts/generate-brand-pngs.mjs | 1 no-useless-assignment |
| scripts/verify-trip-storage-tabs.mjs | 4: 2 useless-assignment, 2 no-unused-vars |
| src/components/DatePicker/DatePicker.tsx | 1 useless-assignment |
| src/components/NumericInput/NumericInput.tsx | 1 unused-expressions |
| src/components/Popover/usePopoverPosition.ts | 1 exhaustive-deps |
| src/components/RegionSelector/RegionSelector.tsx | 1 exhaustive-deps |
| src/components/SaveDataPanel/SaveDataPanel.tsx | 4 exhaustive-deps |
| src/features/currency/CurrencyTool.tsx | 1 exhaustive-deps |
| src/features/forecast/ForecastTool.tsx | 1 exhaustive-deps |
| src/i18n.ts | 2 unused-expressions |
| src/integration.test.tsx | 4: 1 ban-ts-comment, 3 unused-vars |
| src/lib/xlsx/__tests__/fullRoundTrip.test.ts | 6 useless-escape |
| src/lib/xlsx/filename.ts | 1 control-regex |
| src/lib/xlsx/singleSheetBuilder.ts | 2: 1 useless-assignment, 1 unused-vars |
| src/routes/countdown.tsx | 1 rules-of-hooks |
| src/store/settingsStore.ts | 1 prefer-const |

**Extra findings under stock presets**
- triple-slash: one each in 73 test files and `vitest.setup.ts`.
- `no-explicit-any`: GroupSetup.test.tsx 63, CostRow.test.tsx 2, CoupleCard.test.tsx 2.
- Underscore or rest-sibling unused vars: tripStore.ts 3, persistedData.characterization.test.ts 2, and 1 each in tripStore.test.ts, routes/index.test.tsx and TripCostHelp.tabs.test.tsx.

### Design decisions

1. **ESLint `^10.17.0`, with `engines.node` raised to `>=22.13`.** ESLint 10 requires `^20.19.0 || ^22.13.0 || >=24`. ESLint 9 would keep `>=22.12`, but its support is believed to have ended in August 2026 (not verified online).
2. **Also install `@eslint/js ^10.0.1` and `globals ^17.15.1`.** They supply the core recommended rules and the Node and browser globals.
3. **`typescript-eslint ^8.77.0`.** It supports TypeScript `>=4.8.4 <6.1.0`, which covers the installed 5.7.3.
4. **`eslint-plugin-react-hooks ^7.1.1`.** Rules are listed explicitly, so a minor release cannot add any.
5. **Not type-aware.** It gave 695 findings, mostly test noise, and belongs in a separate effort.
6. **Only `react-hooks/rules-of-hooks` (error) and `react-hooks/exhaustive-deps` (warn).** Owner decision. The React Compiler rules are not enabled.
7. **`--max-warnings 0`.** Otherwise `exhaustive-deps` warnings would pass silently.
8. **`triple-slash-reference` off.** It is a preference about how to load types (stylistic, so out of scope), and removing the jest-dom references breaks `tsc`.
9. **`no-explicit-any` off in `src/**/*.test.{ts,tsx}`.** All 67 cases are test mocks; product code stays covered.
10. **`no-unused-vars` accepts `_` prefixes and rest siblings.** This matches how the code already omits fields.
11. **`reportUnusedDisableDirectives: 'error'`.** Stale disables then fail lint.

### Phases

Line numbers refer to current `dev`. Every disable comment is `// eslint-disable-next-line <rule> -- <reason>` on the line directly above the finding, or `{/* ... */}` inside JSX.

#### P1: tooling
**depends_on:** none. **Files:** `package.json`, `package-lock.json`, `eslint.config.js` (new).

**Steps**
1. Run `npm install -D eslint@^10.17.0 @eslint/js@^10.0.1 typescript-eslint@^8.77.0 eslint-plugin-react-hooks@^7.1.1 globals@^17.15.1`.
2. Add the script `"lint": "eslint . --max-warnings 0"`.
3. Set `engines.node` to `>=22.13`, and run `npm install` so the lockfile's root entry matches.
4. Create `eslint.config.js`:

```js
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist/', 'dist-ssr/', '.claude/', '.scratch/', '.tanstack/', '.wrangler/', '.playwright-cli/',
    // Generated files (see AGENTS.md). public/brand/*.png is not lintable.
    'src/routeTree.gen.ts',
    'src/features/forecast/forecastEvents.ts',
    'src/features/trip/airports.generated.ts',
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  { files: ['**/*.{js,mjs,ts,tsx}'], extends: [js.configs.recommended] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true,
      }],
      '@typescript-eslint/triple-slash-reference': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
    languageOptions: { globals: globals.browser },
  },
  { files: ['src/**/*.test.{ts,tsx}'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
  { files: ['*.config.{js,ts}', 'vitest.setup.ts', 'scripts/**/*.mjs'], languageOptions: { globals: globals.node } },
  // Playwright scripts run page.evaluate callbacks in the browser.
  { files: ['scripts/{capture-readme-screenshots,verify-*}.mjs'], languageOptions: { globals: globals.browser } },
);
```

**Acceptance:** `npm run lint` runs and reports 33 problems in 17 files. A different number means the source moved; review the new findings before continuing.
**Checks:** `npm run lint` (expected to fail), `npm run typecheck`.
**docs:** none (P4).

#### P2: non-React findings
**depends_on:** P1.
**Files:** `src/components/NumericInput/NumericInput.tsx`, `src/i18n.ts`, `src/components/DatePicker/DatePicker.tsx`, `src/lib/xlsx/singleSheetBuilder.ts`, `src/store/settingsStore.ts`, `src/lib/xlsx/filename.ts`, `src/integration.test.tsx`, `src/lib/xlsx/__tests__/fullRoundTrip.test.ts`, `scripts/capture-readme-screenshots.mjs`, `scripts/generate-brand-pngs.mjs`, `scripts/verify-trip-storage-tabs.mjs`.

**Steps**
1. NumericInput:26 and i18n:132, 142: turn the ternary statements into `if/else`.
2. DatePicker:126: `let offset: number;`.
3. singleSheetBuilder: delete every `maxCol` line (64, 111, 131, 157, 174, 194, 214). The value is never read.
4. settingsStore:102: use `const`.
5. filename.ts:47: disable `no-control-regex` (stripping control characters is intended).
6. fullRoundTrip:179: write `'["missing"]'` and `'["c1","c1"]'`. The string values are identical.
7. integration.test.tsx:
   - Delete the unused declarations at 399, 400 and 420.
   - Above `// @ts-nocheck`, disable `@typescript-eslint/ban-ts-comment` with the reason that removing it yields 46 type errors, to be fixed separately.
8. Scripts:
   - capture:77: pass `{ cause: retryError }` to `new Error`.
   - generate-brand-pngs:151: `let existing;`.
   - verify-storage:33, 227: drop the `= false` initialisers.
   - verify-storage:263: delete the unused `feedbackText` function.
   - verify-storage:270: remove the `expectedText` parameter of `waitForToast` and the second argument at its calls (lines 80 and 148). Then check whether `expectedToast` near 148 is still used.

**Acceptance:** `npx eslint <these files> --max-warnings 0` passes.
**Checks**
- `npm test -- --run src/components/NumericInput src/i18n.test.ts src/components/DatePicker src/lib/xlsx src/store/settingsStore.test.ts src/integration.test.tsx`
  - Behaviours: stepping up and down, user versus startup language persistence, calendar arrow keys, single-sheet export round trip, filename sanitising.
- `npm run brand:check`, `npm run typecheck`.
- `node --check` on each of the three scripts. They have no unit tests.

**docs:** none.

#### P3: react-hooks findings
**depends_on:** P1.
**Files:** `src/components/RegionSelector/RegionSelector.tsx`, `src/components/RouteEditor/RouteEditor.tsx`, `src/components/ToastViewport/ToastViewport.tsx`, `src/components/Popover/usePopoverPosition.ts`, `src/components/SaveDataPanel/SaveDataPanel.tsx`, `src/features/currency/CurrencyTool.tsx`, `src/features/forecast/ForecastTool.tsx`, `src/routes/countdown.tsx`, `src/routes/countdown.test.tsx` (new).

**Step 1: dependency warnings, reviewed one by one**

| location | resolution | tests |
|---|---|---|
| RegionSelector:29 (missing `startDate`, `endDate`) | **Disable.** The draft and error must reset only when the trip identity changes. Adding the dependencies would reset them on every date edit. | RegionSelector.test, dateClear.integration.test |
| usePopoverPosition:53 (spread deps) | **Disable.** Caller-supplied dependencies are the hook's API. | usePopoverPosition.test, AnchoredPopover.test, Select.test, Tooltip.test |
| CurrencyTool:76 (missing `region`) | **Fix:** add `region`. It already changes together with `availableCurrencies`, and the effect only writes invalid values. | CurrencyTool.test |
| ForecastTool:752 (new `[]` every render) | **Fix:** add module constant `const NO_SUGGESTIONS: GeoLocation[] = [];` and use it for both empty arrays. Arrow keys with no suggestions still yield -1. | ForecastTool.test |
| SaveDataPanel:495, 527, 568, 580 (unnecessary `editSaveSlot`) | **Fix:** remove it from the four arrays. It is a module import from `./saveActions`, so this has no runtime effect. | SaveDataPanel tests |
| RouteEditor:207 (existing disable) | **Keep**, add reason: run only when stops change; `stopEditing` is recreated every render. | RouteEditor.test |
| ToastViewport:88 (existing disable) | **Keep**, move the comment above into the reason: `startTimer` reads only refs and a stable action. | ToastViewport.test |
| ToastViewport:96 (existing disable) | **Keep**, reason: run only on host change. Running every render would clear hover and focus pauses. | ToastViewport.test |

Leave the `prefer-rest-params` disable in `src/lib/analytics.ts` as it is. gtag needs `arguments`.

**Step 2: the hooks-rule error**
- countdown.tsx:7: move the inline component into `function CountdownRoute()` and set `component: CountdownRoute`.
  - No test covers this route. Add `countdown.test.tsx`, following `blog.index.test.tsx` (memory-history router, no triple-slash lines).
  - Set trip dates, open `/countdown?fromTrip=true`, and assert the start and end inputs are prefilled. Also assert they are empty at `/countdown`.

**Step 3:** Run `npx eslint` on these files with `--max-warnings 0`.

**Step 4:** Do not use `--fix` to delete disable comments without reading why they became unused.

**Acceptance:** lint passes on these files, and the only dependency arrays changed are CurrencyTool's one and SaveDataPanel's four.
**Checks:** `npm test -- --run src/components/RegionSelector src/components/RouteEditor src/components/ToastViewport src/components/Popover src/components/Select src/components/Tooltip src/components/SaveDataPanel src/features/currency src/features/forecast src/routes/countdown.test.tsx`, then `npm run typecheck`.
**docs:** none.

#### P4: docs and final validation
**depends_on:** P2, P3.
**Files:** `AGENTS.md`, `README.md`, `docs/HOW-TO-DEPLOY.md`.

**Steps**
1. AGENTS.md, under Validation, add `` - `npm run lint` ``.
2. README.md:
   - Line 40: "Node.js 22.13 or newer".
   - Add `npm run lint` to the command table.
   - Line 55: delete "There is no lint script in `package.json`." and keep the rest of the paragraph.
3. docs/HOW-TO-DEPLOY.md:20: change 22.12 to 22.13.
4. Run the overall checks.

**Acceptance:** every overall check passes.
**docs:** `docs/HOW-TO-DEPLOY.md`, `README.md`, `AGENTS.md`. No CHANGELOG entry (no traveller-visible change). `docs/ARCHITECTURE.md` and `docs/DESIGN.md` are unaffected.

### Acceptance criteria

From the scope:
- `npm run lint` exists, using a flat config with typescript-eslint and react-hooks.
- It is listed under Validation in AGENTS.md, and the README no longer says there is no lint script.
- The three generated source files are ignored.
- No formatter or stylistic plugin is added.
- Every dependency warning has an individual resolution (P3).

Proposed, not from user:
- `npm run lint` exits 0 with 0 warnings.
- Every new disable comment names its rule and a reason.
- There is no intended UI or behaviour change, and the existing tests pass without weakened assertions.

The Vite config loader constraint needs no work: no Vite or Vitest config is touched.

### Checks (overall)

| command | passing means |
|---|---|
| `npm run lint` | exit 0, no problems |
| `npm run typecheck` | exit 0 |
| `npm test -- --run` | all tests pass |
| `npm run build` | build and prerender succeed |
| `npm run brand:check` | no drift (the generator script is edited) |
| `git status --short` | only intended files, plus the untouched `docs/plans/power-hour/` |

`i18n:check` is not needed because no strings change.

### Manual checks (owner)
Confirm that the Cloudflare Pages Node version setting is 22.13 or newer. The dashboard setting is not visible from the repo.

### "Apply to every X" exceptions
- **All findings fixed:** the exceptions are the targeted disables in P2 and P3, the three existing dependency disables that stay, and `analytics.ts`.
- **All files linted:** the exceptions are the three generated files and the build or tool output directories.
- **All rules on:** the exceptions are `triple-slash-reference` everywhere and `no-explicit-any` in tests.

### Risks and open questions

**Risks**
- **The full test suite and build have not been run against the fixes.** The simulation covered lint, `tsc -b` and focused tests for the React changes (30 files, 431 tests); the non-React fixes were checked with lint and `tsc -b` only, on the first draft.
- **`verify-trip-storage-tabs.mjs` has no automated test.** To exercise it, run it by hand against `npm run dev` with Playwright browsers installed.

**Open questions (optional, none blocking)**
- Add a CI workflow that runs lint? None is planned.
- Add `npm run lint` to `.githooks/pre-push` or to the release-site skill's checks? Neither is planned.
- Follow-ups outside this plan: type-aware rules such as `no-floating-promises`, and removing `@ts-nocheck` from `integration.test.tsx`.

### ADR candidates
None. The lint choices are cheap to reverse.

### Assumptions to confirm

| assumption | why | alternative |
|---|---|---|
| The Node minimum can rise from 22.12 to 22.13 | ESLint 10 requires it | Use ESLint `^9.39.5` and keep 22.12, on a release believed unsupported |
| Warnings fail lint | Dependency warnings should not pile up | Drop `--max-warnings 0` |
| Triple-slash references count as style | Avoids editing about 74 files | Replace them with one central jest-dom reference in `src/vite-env.d.ts` (the planner checked that `tsc` passes) and delete the rest |

### Out of scope / do not touch
- No formatter, stylistic rules or CI workflow.
- Do not hand-edit generated files, and do not run `tsr generate`.
- Do not change Vite or Vitest configs.
- Leave `docs/plans/power-hour/` alone.
- Do not push or merge.

## Run log
### 1. Planned (2026-12-23)
- Planner: sonnet, medium (native Plan subagent); revised by the coordinator to the two classic hooks rules.
- plan_time: n/a. plan_usage: approx +8% session, +1% weekly (includes other sessions and review time). Scouts: none.
- Approved by the owner (item 632).

### 2. Implementer started (2026-12-24)
- claude, sonnet, medium (requested by the coordinator). Dispatch ctx_2a72ef121f06, Run run_e7a7f9219c0f. Pre-start usage: claude session 1%, weekly 0%.
- Base commit d9d9d58.

### 3. Implementer report (2026-12-24)
- cost: stage=implement harness=claude model=sonnet/medium time=17m usage=+10% session, +2% weekly
- STATUS done; DELEGATION delegated. PHASES: P1-P3 sonnet, P4 haiku, all done. MODELS: orchestrator Sonnet 5.6 medium.
- FILES CHANGED: the plan files, plus docs/DATA-SOURCES-AND-APIS.md (stale 22.12, not in P4 list).
- CHECKS RUN: lint, typecheck, test (168 files, 1892 tests), build, brand:check, git diff --check all pass. i18n:check not run (no strings).
- DEVIATIONS: DATA-SOURCES-AND-APIS.md edit; maxCol comment removed; npm moved transitive flatted 3.4.2 to 3.6.1. No existing assertions changed.
- OPEN ISSUES: transitive deps of eslint 10.17.0 (hookified 3.3.1, hashery 3.0.6) declare node >=22.18 while the plan sets >=22.13 (EBADENGINE expected on 22.13-22.17, untested); npm reported 22 vulnerabilities (contribution of new packages unchecked); two scripts only syntax-checked and linted; manual check pending: Cloudflare Pages Node version.

### 4. Review round 1 (2026-12-24)
- cost: stage=review harness=antigravity model=gemini-helium/medium time=4m usage=+0% session, +0% weekly
- Reviewer antigravity gemini-helium medium. VERDICT clean.
- F1 minor bug root=plan package.json:6 (and README.md:40, docs/HOW-TO-DEPLOY.md:20, docs/DATA-SOURCES-AND-APIS.md:91) eslint 10.17.0 transitive dev deps hashery and hookified declare node >=22.18, engines says >=22.13 -> raise to >=22.18 in all four, or keep and accept the warnings. Needs an owner decision (changes the plan); asked the coordinator.
- CHECKS: lint, typecheck, brand:check, script syntax, git diff --check pass; focused vitest 680 passed, 1 timeout in src/integration.test.tsx that passed 32/32 rerun alone. Not reviewed: build, full suite, running the two scripts, npm audit.

### 5. Fix round sent (2026-12-24)
- Owner decision (relayed by the coordinator): apply F1 by raising the Node minimum to >=22.18. This changes the approved plan, which said >=22.13 (design decision 1, P1 step 3, P4 steps 2-3, assumption 1).
- Sent to the implementer as follow-up dispatch ctx_7c0412cc1420. Pre-fix usage: claude session 15%, weekly 2%.

### 6. Fix result and final summary (2026-12-24)
- cost: stage=fixes harness=claude model=sonnet/medium time=2m usage=+0% session, +0% weekly
- F1 fixed: Node minimum >=22.18 in package.json, lockfile root entry, README, HOW-TO-DEPLOY, DATA-SOURCES-AND-APIS. Changed from the approved >=22.13 by owner decision. DELEGATION direct; model Sonnet 5.6. No re-review (version strings only, diff checked by the coordinator).
- Fix checks: typecheck, build, git diff --check pass. npm run lint FAILS in this worktree only on untracked scratch scripts under docs/plans/da-cleanup-round/scratch/ (not from this run); passes with --ignore-pattern "docs/plans/**". Full suite (1892 passed) and brand:check ran before the fix round.
- Built: ESLint 10 flat config and npm run lint, 33 findings resolved, countdown route test, docs updated (AGENTS.md, README, HOW-TO-DEPLOY, DATA-SOURCES-AND-APIS).
- Open: eslint.config.js does not ignore docs/plans/, so other tasks' scratch scripts fail lint (suggested one-line follow-up); Cloudflare Pages Node version must be 22.18 or newer (owner check); npm reports 22 vulnerabilities (unchecked); two Playwright scripts not run. Nothing committed or pushed.
- Cost summary (size L): plan n/a (+8% session, +1% weekly) sonnet/medium; implement sonnet/medium 17m (+10% session, +2% weekly); review antigravity gemini-helium/medium 4m (+0%); fixes sonnet/medium 2m (+0%). Total measured time 23m.

### 7. Lint ignore and commit (2026-12-24)
- Coordinator task: added 'docs/plans/**' to globalIgnores in eslint.config.js (not in the approved plan). npm run lint passes (exit 0).
- Committed on dev: linter work and this plan file only; another run's changes in the same tree were left unstaged. Not pushed.

<!-- run-log-end -->
