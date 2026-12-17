---
name: workbook-group-identity
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra
implementer: codex gpt-6.1-terra medium
dispatch: ctx_d21a0047cded
created: 2026-12-15
phases: 3/3
size: L
files: 23
plan_time: n/a
plan_usage: n/a
review: fixed
reviewer: antigravity/gemini-4-hydrogen
review_rounds: 2
findings: 6
fixed: 6
dropped: 0
fix_cats: {}
fix_roots: {}
---

# Plan: workbook-group-identity

## Plan (approved)

Source: [Travel Toolkit code review](../../reports/2026-12-15-travel-toolkit-code-review.md). Terra was requested; the runtime did not expose the effective model or reasoning effort.

Preserve cost and traveller relationships when groups share a name. This is aligned and in strategy under trip data portability.

### Overview

Size L · 3 phases · 23 files · 0 parallel_safe · longest chain P1 → P2 → P3 · high risk because the workbook is a public file contract.

### P1 · Preserve group identity in both layouts

- Depends on none. Parallel safe no. Effort heavy because both readers, writers and compatibility fixtures change.
- Own `src/lib/xlsx/{types,constants,singleSheetBuilder,threeSheetBuilder,singleSheetParser,threeSheetParser,validate,importWorkbook}.ts`, `src/lib/xlsx/__tests__/{fullRoundTrip,importWorkbook,metaRoundTrip}.test.ts`, and `docs/data-sync-readiness.md`.
- Export XLSX schema 3 by default in both layouts and keep document and storage versions. Add dedicated identity columns adjacent to or beyond existing fixed sections after verifying offsets, plus ID references for costs and non-paying travellers. Keep human-readable names. Bind metadata to its row, including after spreadsheet row reordering.
- For schema 3, an ID is required on every group and every applicable explicit reference. Decode assignment IDs as a JSON array of opaque strings, separate from the visible comma-delimited names. Resolve by ID even if a display name was edited. Reject duplicate IDs, repeated IDs within one cost, dangling IDs, missing required IDs, conflicting encodings and incorrect assignment cardinality before applying anything. Preserve intentional duplicate display names. Shared costs carry no group assignment. Every non-paying traveller row requires a valid parent ID. Never use the legacy first-group fallback for schema 3.
- For schema 1/2 and recognized markerless files, resolve supplied names against original normalized group names before name deduplication. Reject ambiguous references and surface a recovery message. Preserve existing legacy warnings and normalization for unrelated fields. A version 3 file with missing or partially copied identity columns is invalid. A stripped version marker alongside schema 3 identity headers must also be rejected, so it cannot silently enter the legacy path. Importing supported older bytes creates an in-memory snapshot; no bulk migration or rewrite of old files occurs.
- Keep the current newer-schema warning/best-effort contract only for future workbooks whose identity headers and data pass the schema 3 checks. A v1.6.1 reader already imports newer schemas best-effort and ignores new IDs, so opening a v3 file there can misassign duplicate names. Document that limit explicitly. Byte acceptance by the old reader is insufficient to establish compatibility.
- Test both layouts with identical and comma-containing names, separate individual/subset costs and children, semantic associations, full-row reordering with identity columns, and calculated totals. Test unambiguous markerless and schema 1/2 imports, missing marker with identity headers, partially populated schema 3, ambiguity, bad IDs, future schema 4 with and without readable identity fields, and a v2-reader compatibility fixture. Keep existing Sheets sections and field offsets stable. Run `npm test -- --run src/lib/xlsx src/lib/calculations.test.ts`.
- Docs update workbook schema and compatibility.

The single-sheet positions H, K and S follow the existing group, traveller and cost fields without shifting neighboring sections. In the three-sheet layout, append cost identity after existing cost link fields, and append group and parent IDs to their respective Party sections. Keep A1/A3/A4 layout recognition and the Summary/Costs/Party sheet names intact. A spreadsheet sort must carry identity cells with the corresponding records.

### P2 · Explain rejected imports

- Depends on P1. Parallel safe no. Effort medium. UI yes.
- Own `src/components/SaveDataPanel/{useImportTrip.ts,SaveDataPanel.test.tsx}`, `src/i18n.ts`, `src/i18n/locales/{fr-CA,fr-FR,es-ES,es-MX}.ts`, `docs/{DESIGN,ARCHITECTURE}.md` and `CHANGELOG.md`.
- Map typed legacy ambiguity and invalid identity data to existing localized import error feedback with distinct recovery guidance. Explain that legacy group names must be distinguished before re-export. Cover both layouts through the active-trip import flow. Assert failure preserves the active trip, dirty state and saved slots, and valid import still applies normally.
- Run `npm test -- --run src/components/SaveDataPanel` and `npm run i18n:check`.
- Docs update import feedback, workbook compatibility and undated changelog.

### P3 · Record the public format decision

- Depends on P2. Parallel safe no. Effort low. Own `docs/decisions/0002-workbook-group-identity.md`. Record accepted design, consequences and the rejected name-only alternative. Check the recorded contract against both builders and parsers. Docs ADR.

### UI spec, owner checks and scope

Reuse accessible toast announcement, dismissal, focus and layer behavior. Check 320 px and desktop in light and dark, including keyboard-triggered import failure. Avoid a new modal or layout. Owner check exports both layouts and opens them in the usual spreadsheet app, then imports each with a schema 3-capable reader and verifies relationships. No JSON, PDF, cloud sync or release work.

**Owner decision (2026-12-15).** Export schema 3 by default, require a schema 3-capable Travel Toolkit reader for faithful round trips, and reject ambiguous older imports before applying the imported trip. Recovery is to reopen the source trip if available and distinguish its group names or export it from the upgraded app. This plan adds no schema 2 export mode or automatic downgrade. Check the next ADR number before implementation.

### Overall checks

Run `npm run typecheck`, `npm test -- --run`, `npm run i18n:check`, `npm run capture:readme-screenshots`, and `npm run build`. Confirm all phase acceptance cases and record any unavailable check with its reason.

## Run log

### 1. Planned (2026-12-15)

- Owner approved the plan for commit.
- Requested planner `gpt-6.1-terra`. Effective model and effort were not independently available.
- Planning time and usage `n/a`.

### 2. Plan recheck and implementer started (2026-12-16)

- Recheck vs code at 7efe8e9: all plan paths exist, ADR 0002 is next free number, no conflict found. Plan-unowned xlsx files (costLinks, metaRows, exportWorkbook) not expected to change.
- Implementer codex gpt-6.1-terra medium, dispatch ctx_d21a0047cded, run run_7ae818a47caf. Phase-by-phase: coordinator commits after each verified phase. Pre-start usage: codex session 43%, weekly 75%.

### 3. Owner decisions for P1 (2026-12-16, via Gina)

- Implementer asked about two format details. Approved: names are display-only; conflicting encodings = unparseable/non-array ID cell, non-string element, or count mismatch between visible name list and ID array. Shared costs write a blank assignment ID cell; blank and [] both read as none; a non-blank non-array cell is rejected. Sent to implementer; ADR (P3) must record both.

### 4. Owner decision: drop name-count check (2026-12-16, via Gina)

- Comma-joined visible names are ambiguous ('A, B' vs 'A' and 'B'). Approved option (a): ID array is sole source of truth; visible names never parsed in schema 3; supersedes the count-mismatch part of entry 3. Test for the A, B vs A and B case required. ADR (P3) must record it.

### 5. P1 implemented, reviewed, committed (2026-12-16)

- Implementer codex gpt-6.1-terra medium (P1 via terra_phase_1 low). Two follow-up rounds (stopsLinks ripple fixtures; test gaps and durable v2-reader emulation test). I removed the untracked __v161_scratch copy.
- Review: antigravity gemini-4-hydrogen high, fixes-needed, 2 minor (split normalization before cardinality check; unguarded schema detection in singleSheetParser). Both fixed by the same implementer with regression tests; no re-review.
- Checks (implementer): focused 155 pass, typecheck pass, full suite 1791 pass, build pass (circular-chunk/size warnings), diff --check pass. Hydrogen ran focused xlsx tests and typecheck.
- Commit bdc6380 feat(xlsx): preserve group identity with schema 3 workbook IDs.
- Limits: v2-reader compatibility is an inline emulation of name lookup, not the executed old reader; legacy cost and child ambiguity are exercised together.

### 6. P2 and P3 committed (2026-12-16)

- P2 (luna_phase_2, terra orchestrator): reviewed by gemini-4-hydrogen high, fixes-needed (2 major: misleading recovery text, missing generic-failure test; 2 minor: fr-FR grammar, ARCHITECTURE placement). All fixed by the same implementer; no re-review. Committed dc87b15. Checks: focused 204, i18n 814, typecheck, full suite 1798, build pass.
- P3 ADR docs/decisions/0002-workbook-group-identity.md written by the implementer; I checked it against builders (columns H/K/S single sheet; Party E and C, Costs J three-sheet). No review run (docs only). Committed 1a68d0d.
- Deviation noted: parsers still split visible names for schema 3 before validation replaces them with the ID array; docs say names are display-only and ignored.
- Not run: npm run capture:readme-screenshots (no visible layout change; failure toast text only); manual owner checks pending (export both layouts, open in spreadsheet app, re-import).
- cost: implement stage codex gpt-6.1-terra/medium; review stage antigravity gemini-4-hydrogen/high x2; usage n/a beyond pre-start codex session 43% / weekly 75%.

<!-- run-log-end -->
