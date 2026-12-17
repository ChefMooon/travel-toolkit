// ── Sheet names (three-sheet schema) ──
export const SHEET_SUMMARY = 'Summary';
export const SHEET_COSTS = 'Costs';
export const SHEET_PARTY = 'Party';
export const SHEET_STOPS = 'Stops';

// ── Single-sheet fixed cell positions ──
export const SS_SUMMARY_LABEL = 'A1';
export const SS_TRIP_NAME_ROW = 4;
export const SS_GLOBAL_MARKUP_ROW = 5;
export const SS_REGION_ROW = 6;
export const SS_TARGET_CURRENCY_ROW = 7;

export const SS_SECTION_LABEL_ROW = 0; // row 1 (0-indexed)
export const SS_SECTION_HEADER_ROW = 1; // row 2 (0-indexed)
export const SS_SECTION_DATA_START_ROW = 2; // row 3 (0-indexed)

export const SS_PARTY_COL = 3; // column D (0-indexed)
export const SS_NPT_COL = 8; // column I (0-indexed)
export const SS_COST_HEADER_COL = 5; // column F (0-indexed)
export const SS_COST_COL = 11; // column L (0-indexed)
export const SS_EXCHANGE_COL = 19; // column T (0-indexed)
export const SS_COST_LINK_COL = 23; // column X (0-indexed)
export const SS_STOPS_COL = 26; // column AA (0-indexed)
export const SS_COST_HEADER_ROW = 0; // row 1 (0-indexed)

export const SS_PARTY_START_ROW = 9; // row 10 (0-indexed), header at row 10, data from row 11

export const SS_META_FIRST_ROW = 10; // row 11 (0-indexed)
export const SS_META_LAST_SCAN_ROW = 40;
export const META_LABELS = ['Trip UUID','Created At','Updated At','Revision','Document Schema','Forked From','Rates Fetched At','Rates Source','Rates As Of'] as const;

// ── Cost ledger column headers (shared by both schemas) ──
export const COST_HEADERS = [
  'Name',
  'Currency',
  'Amount',
  'Markup',
  'Split',
  'Assigned To',
  'Type',
] as const;

// ── Cost link headers (Costs columns 7-8 in three-sheet; X:Y in single-sheet) ──
export const COST_LINK_HEADERS = ['Where', 'Date'] as const;

// ── Stop headers ──
export const STOP_HEADERS = ['Stop #', 'Label', 'Code', 'Arrive', 'Depart'] as const;

// ── Party column headers ──
export const PARTY_COUPLE_HEADERS = [
  'Name',
  'Color Index',
  'Icon Index',
  'Sort Order',
] as const;

export const PARTY_NPT_HEADERS = [
  'Label',
  'Parent Group',
] as const;

// ── Exchange rate headers ──
export const EXCHANGE_RATE_HEADERS = [
  'Currency',
  'Rate to USD',
  'Overridden',
] as const;

// Identity fields extend existing sections without moving their columns.
export const GROUP_ID_HEADER = 'Group ID';
export const PARENT_ID_HEADER = 'Parent Group ID';
export const ASSIGNMENT_IDS_HEADER = 'Assigned Group IDs';
