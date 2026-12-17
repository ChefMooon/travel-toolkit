import type { WorkBook } from 'xlsx';
import type { ExportableSnapshot } from './types';
import { XLSX_SCHEMA_VERSION } from './types';
import { formatWhere } from './costLinks';
import { buildMetaRows } from './metaRows';
import {
  GROUP_ID_HEADER, PARENT_ID_HEADER, ASSIGNMENT_IDS_HEADER,
  COST_HEADERS,
  COST_LINK_HEADERS,
  STOP_HEADERS,
  EXCHANGE_RATE_HEADERS,
  SS_COST_COL,
  SS_COST_LINK_COL,
  SS_STOPS_COL,
  SS_EXCHANGE_COL,
  SS_NPT_COL,
  SS_PARTY_COL,
  SS_SECTION_DATA_START_ROW,
  SS_SECTION_HEADER_ROW,
  SS_SECTION_LABEL_ROW,
  SS_META_FIRST_ROW,
} from './constants';

/**
 * Build a single-sheet workbook (v1 schema).
 *
 * Layout:
 *   A1   : "Summary"
 *   A2:B2: "schema" / version
 *   A3:B3: "Trip ID" / value
 *   A4:B4: "Trip Name" / value
 *   A5:B5: "Global Markup" / value
 *   A6:B6: "Region" / value
 *   A7:B7: "Trip Currency" / value
 *   A10:B10: "Extra Currencies" / comma list (only when the trip has extras)
 *   A11:B19: trip identity and rate provenance rows
 *
 *   D1           : "Travelling Party"
 *   D2:G2        : couple headers
 *   D3+          : couple rows
 *
 *   I1           : "Non-Paying Travellers"
 *   I2:J2        : NPT headers
 *   I3+          : NPT rows
 *
 *   L1           : "Cost Ledger"
 *   L2:R2        : cost headers
 *   L3+          : cost rows
 *
 *   T1           : "Exchange Rates"
 *   T2:V2        : exchange headers
 *   T3+          : rate rows
 *
 *   X1:Y2        : "Cost Links" (Where, Date); rows align with the ledger
 *   AA1:AE2      : "Stops" (Stop #, Label, Code, Arrive, Depart)
 */
export function buildSingleSheet(
  snapshot: ExportableSnapshot,
  XLSX: typeof import('xlsx'),
): WorkBook {
  const rows: (string | number | boolean | null)[][] = [];

  // Helper to track max columns for range
  let maxCol = 0;

  // ── Summary region (columns A-B) ──
  rows[0] = ['Summary'];
  rows[1] = ['schema', XLSX_SCHEMA_VERSION];
  rows[2] = ['Trip ID', snapshot.tripId];
  rows[3] = ['Trip Name', snapshot.tripName];
  rows[4] = ['Global Markup', snapshot.globalMarkup];
  rows[5] = ['Region', snapshot.region];
  rows[6] = ['Trip Currency', snapshot.targetCurrency];
  rows[7] = ['Trip Start Date', snapshot.tripStartDate ?? ''];
  rows[8] = ['Trip End Date', snapshot.tripEndDate ?? ''];

  if ((snapshot.extraCurrencies ?? []).length > 0) {
    ensureRow(rows, 9);
    rows[9]![0] = 'Extra Currencies';
    rows[9]![1] = snapshot.extraCurrencies!.join(', ');
  }

  buildMetaRows(snapshot).forEach(([label, value], i) => {
    const row = SS_META_FIRST_ROW + i;
    ensureRow(rows, row);
    rows[row]![0] = label;
    rows[row]![1] = value;
  });

  // ── Travelling Party region at D1 ──
  ensureRow(rows, SS_SECTION_LABEL_ROW);
  rows[SS_SECTION_LABEL_ROW]![SS_PARTY_COL] = 'Travelling Party';

  ensureRow(rows, SS_SECTION_HEADER_ROW);
  rows[SS_SECTION_HEADER_ROW]![SS_PARTY_COL] = 'Name';
  rows[SS_SECTION_HEADER_ROW]![SS_PARTY_COL + 1] = 'Color Index';
  rows[SS_SECTION_HEADER_ROW]![SS_PARTY_COL + 2] = 'Icon Index';
  rows[SS_SECTION_HEADER_ROW]![SS_PARTY_COL + 3] = 'Sort Order';
  rows[SS_SECTION_HEADER_ROW]![SS_PARTY_COL + 4] = GROUP_ID_HEADER;

  for (let i = 0; i < snapshot.couples.length; i++) {
    const couple = snapshot.couples[i]!;
    const rowIdx = SS_SECTION_DATA_START_ROW + i;
    ensureRow(rows, rowIdx);
    rows[rowIdx]![SS_PARTY_COL] = couple.name;
    rows[rowIdx]![SS_PARTY_COL + 1] = couple.colorIndex;
    rows[rowIdx]![SS_PARTY_COL + 2] = couple.iconIndex;
    rows[rowIdx]![SS_PARTY_COL + 3] = couple.sortOrder;
    rows[rowIdx]![SS_PARTY_COL + 4] = couple.id;
  }
  maxCol = Math.max(maxCol, SS_PARTY_COL + 3);

  // ── Non-Paying Travellers region at I1 ──
  ensureRow(rows, SS_SECTION_LABEL_ROW);
  rows[SS_SECTION_LABEL_ROW]![SS_NPT_COL] = 'Non-Paying Travellers';

  ensureRow(rows, SS_SECTION_HEADER_ROW);
  rows[SS_SECTION_HEADER_ROW]![SS_NPT_COL] = 'Label';
  rows[SS_SECTION_HEADER_ROW]![SS_NPT_COL + 1] = 'Parent Group';
  rows[SS_SECTION_HEADER_ROW]![SS_NPT_COL + 2] = PARENT_ID_HEADER;

  for (let i = 0; i < snapshot.nonPayingTravellers.length; i++) {
    const npt = snapshot.nonPayingTravellers[i]!;
    const parentName = snapshot.couples.find((c) => c.id === npt.coupleId)?.name ?? '';
    const rowIdx = SS_SECTION_DATA_START_ROW + i;
    ensureRow(rows, rowIdx);
    rows[rowIdx]![SS_NPT_COL] = npt.label;
    rows[rowIdx]![SS_NPT_COL + 1] = parentName;
    rows[rowIdx]![SS_NPT_COL + 2] = npt.coupleId;
  }
  maxCol = Math.max(maxCol, SS_NPT_COL + 1);

  // ── Cost ledger region at L1 ──
  ensureRow(rows, SS_SECTION_LABEL_ROW);
  rows[SS_SECTION_LABEL_ROW]![SS_COST_COL] = 'Cost Ledger';

  ensureRow(rows, SS_SECTION_HEADER_ROW);
  for (let c = 0; c < COST_HEADERS.length; c++) {
    rows[SS_SECTION_HEADER_ROW]![SS_COST_COL + c] = COST_HEADERS[c]!;
  }

  rows[SS_SECTION_HEADER_ROW]![SS_COST_COL + 7] = ASSIGNMENT_IDS_HEADER;
  for (let i = 0; i < snapshot.costs.length; i++) {
    const cost = snapshot.costs[i]!;
    const rowIdx = SS_SECTION_DATA_START_ROW + i;
    ensureRow(rows, rowIdx);
    const coupleNames = resolveAssignedNames(cost.assignedCoupleIds, snapshot.couples);
    rows[rowIdx]![SS_COST_COL] = cost.name;
    rows[rowIdx]![SS_COST_COL + 1] = cost.currency;
    rows[rowIdx]![SS_COST_COL + 2] = cost.value;
    rows[rowIdx]![SS_COST_COL + 3] = cost.markupOverride ?? '';
    rows[rowIdx]![SS_COST_COL + 4] = cost.splitType;
    rows[rowIdx]![SS_COST_COL + 5] = coupleNames;
    rows[rowIdx]![SS_COST_COL + 6] = cost.type ?? '';
    rows[rowIdx]![SS_COST_COL + 7] = cost.splitType === 'shared' ? '' : JSON.stringify(cost.assignedCoupleIds);
  }
  maxCol = Math.max(maxCol, SS_COST_COL + COST_HEADERS.length - 1);

  // ── Cost Links region at X1 (rows align with the ledger) ──
  const stops = snapshot.stops ?? [];
  if (snapshot.costs.some((cost) => cost.location || cost.date)) {
    ensureRow(rows, SS_SECTION_LABEL_ROW);
    rows[SS_SECTION_LABEL_ROW]![SS_COST_LINK_COL] = 'Cost Links';
    ensureRow(rows, SS_SECTION_HEADER_ROW);
    rows[SS_SECTION_HEADER_ROW]![SS_COST_LINK_COL] = COST_LINK_HEADERS[0];
    rows[SS_SECTION_HEADER_ROW]![SS_COST_LINK_COL + 1] = COST_LINK_HEADERS[1];
    for (let i = 0; i < snapshot.costs.length; i++) {
      const cost = snapshot.costs[i]!;
      const rowIdx = SS_SECTION_DATA_START_ROW + i;
      ensureRow(rows, rowIdx);
      rows[rowIdx]![SS_COST_LINK_COL] = formatWhere(cost, stops);
      rows[rowIdx]![SS_COST_LINK_COL + 1] = cost.date ?? '';
    }
    maxCol = Math.max(maxCol, SS_COST_LINK_COL + 1);
  }

  // ── Stops region at AA1 ──
  if (stops.length > 0) {
    ensureRow(rows, SS_SECTION_LABEL_ROW);
    rows[SS_SECTION_LABEL_ROW]![SS_STOPS_COL] = 'Stops';
    ensureRow(rows, SS_SECTION_HEADER_ROW);
    for (let c = 0; c < STOP_HEADERS.length; c++) {
      rows[SS_SECTION_HEADER_ROW]![SS_STOPS_COL + c] = STOP_HEADERS[c]!;
    }
    stops.forEach((stop, i) => {
      const rowIdx = SS_SECTION_DATA_START_ROW + i;
      ensureRow(rows, rowIdx);
      rows[rowIdx]![SS_STOPS_COL] = i + 1;
      rows[rowIdx]![SS_STOPS_COL + 1] = stop.label;
      rows[rowIdx]![SS_STOPS_COL + 2] = stop.code ?? '';
      rows[rowIdx]![SS_STOPS_COL + 3] = stop.arriveDate ?? '';
      rows[rowIdx]![SS_STOPS_COL + 4] = stop.departDate ?? '';
    });
    maxCol = Math.max(maxCol, SS_STOPS_COL + 4);
  }

  // ── Exchange Rates region at T1 ──
  ensureRow(rows, SS_SECTION_LABEL_ROW);
  rows[SS_SECTION_LABEL_ROW]![SS_EXCHANGE_COL] = 'Exchange Rates';

  ensureRow(rows, SS_SECTION_HEADER_ROW);
  rows[SS_SECTION_HEADER_ROW]![SS_EXCHANGE_COL] = EXCHANGE_RATE_HEADERS[0]!;
  rows[SS_SECTION_HEADER_ROW]![SS_EXCHANGE_COL + 1] = EXCHANGE_RATE_HEADERS[1]!;
  rows[SS_SECTION_HEADER_ROW]![SS_EXCHANGE_COL + 2] = EXCHANGE_RATE_HEADERS[2]!;

  for (let i = 0; i < snapshot.exchangeRates.length; i++) {
    const rate = snapshot.exchangeRates[i]!;
    const rowIdx = SS_SECTION_DATA_START_ROW + i;
    ensureRow(rows, rowIdx);
    rows[rowIdx]![SS_EXCHANGE_COL] = rate.currency;
    rows[rowIdx]![SS_EXCHANGE_COL + 1] = rate.rateToUSD;
    rows[rowIdx]![SS_EXCHANGE_COL + 2] = rate.isOverridden ? 'yes' : 'no';
  }
  maxCol = Math.max(maxCol, SS_EXCHANGE_COL + 2);

  // Convert rows → sheet
  const aoa = rows.map((row) => row ?? []);
  const sheet = XLSX.utils.aoa_to_sheet(aoa);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Trip');
  return wb;
}

// ── Helpers ──

function ensureRow(rows: (string | number | boolean | null)[][], idx: number): void {
  if (!rows[idx]) {
    rows[idx] = [];
  }
}

function resolveAssignedNames(ids: string[], couples: ExportableSnapshot['couples']): string {
  return ids
    .map((id) => couples.find((c) => c.id === id)?.name ?? id)
    .join(', ');
}
