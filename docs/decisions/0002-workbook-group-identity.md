# Preserve group identity in workbooks

**Status:** Accepted

## Context

Group names are editable and need not be unique. Name-only workbook references
can therefore attach a cost or non-paying traveller to the wrong group, and a
comma in a name makes the displayed comma-delimited assignment list ambiguous.
Workbooks are a public, offline data interchange format in both supported layouts.

## Decision

Export workbook schema 3 by default, retaining human-readable names and adding
opaque group IDs on each group row, parent IDs on traveller rows, and JSON arrays
of assigned group IDs on cost rows. Visible names are display-only and ignored
for schema 3 assignment decisions; the ID array is the sole source of truth.
There is no name-count check because comma-joined names cannot be counted
unambiguously.

Shared costs write a blank assignment ID cell. On import, a blank cell and `[]`
both mean no assignment; non-blank cells must be JSON arrays. IDs and references
must be valid, unique where required, and match the cardinality of the cost kind.
Invalid or incomplete identity data is rejected before applying the import.

In the single-sheet layout, group IDs are in H, parent IDs in K, and assignment
IDs in S, with headers on row 2 and data from row 3. In the three-sheet layout,
group IDs are in Party E, parent IDs in Party C in the non-paying traveller
section, and assignment IDs in Costs J. Identity cells stay with their records
when spreadsheet rows are reordered; existing sections and columns remain in
place.

Schema 1, schema 2, and recognized markerless imports resolve names against the
original group names. Ambiguous legacy references are rejected before applying
the import; recovery is to distinguish names in the source trip or export the
source trip from an upgraded app. There is no schema 2 export mode or automatic
downgrade. Future schemas are imported best-effort only when their identity
fields satisfy schema 3 validation.

## Consequences

- Duplicate and comma-containing names can retain their cost and traveller
  relationships when read by a schema 3-capable Travel Toolkit.
- Version 1.6.1 accepts newer workbooks best-effort but ignores IDs and can
  misassign duplicate names. Byte acceptance does not establish faithful
  compatibility; use a schema 3-capable reader for round trips.
- Missing, partially copied, malformed, or dangling identity fields cause a
  rejected import rather than an inferred group assignment.
- Name-only references were rejected as an alternative because they cannot
  distinguish groups with the same name and can silently change relationships.

## References

- [Data sync readiness](../data-sync-readiness.md)
- [Single-sheet builder](../../src/lib/xlsx/singleSheetBuilder.ts) and [parser](../../src/lib/xlsx/singleSheetParser.ts)
- [Three-sheet builder](../../src/lib/xlsx/threeSheetBuilder.ts) and [parser](../../src/lib/xlsx/threeSheetParser.ts)
- [Workbook validation](../../src/lib/xlsx/validate.ts)
