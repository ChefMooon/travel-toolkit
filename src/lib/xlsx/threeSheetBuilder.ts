import type { WorkBook } from 'xlsx';
import type { ExportableSnapshot } from './types';
import { XLSX_SCHEMA_VERSION } from './types';
import {
  GROUP_ID_HEADER, PARENT_ID_HEADER, ASSIGNMENT_IDS_HEADER,
  SHEET_SUMMARY,
  SHEET_COSTS,
  SHEET_PARTY,
  SHEET_STOPS,
  COST_HEADERS,
  COST_LINK_HEADERS,
  STOP_HEADERS,
  EXCHANGE_RATE_HEADERS,
} from './constants';
import { formatWhere } from './costLinks';
import { buildMetaRows } from './metaRows';

/**
 * Build a three-sheet workbook (v2 schema).
 *
 * Sheets:
 *   Summary — trip metadata + exchange rates
 *   Costs   — tabular cost ledger
 *   Party   — couples + non-paying travellers
 */
export function buildThreeSheet(
  snapshot: ExportableSnapshot,
  XLSX: typeof import('xlsx'),
): WorkBook {
  const wb = XLSX.utils.book_new();
  const extraCurrencies = snapshot.extraCurrencies ?? [];

  // ── Summary sheet ──
  const summaryAoa: (string | number | boolean)[][] = [
    ['schema', XLSX_SCHEMA_VERSION],
    ['Trip ID', snapshot.tripId],
    ['Trip Name', snapshot.tripName],
    ['Global Markup', snapshot.globalMarkup],
    ['Region', snapshot.region],
    ['Trip Currency', snapshot.targetCurrency],
    ['Trip Start Date', snapshot.tripStartDate ?? ''],
    ['Trip End Date', snapshot.tripEndDate ?? ''],
    ...(extraCurrencies.length > 0 ? [['Extra Currencies', extraCurrencies.join(', ')]] : []),
    ...buildMetaRows(snapshot).map(([label, value]) => [label, value]),
    [],
    ['Exchange Rates'],
    [...EXCHANGE_RATE_HEADERS],
  ];

  for (const rate of snapshot.exchangeRates) {
    summaryAoa.push([rate.currency, rate.rateToUSD, rate.isOverridden ? 'yes' : 'no']);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryAoa), SHEET_SUMMARY);

  // ── Costs sheet ──
  const costsAoa: (string | number)[][] = [
    [...COST_HEADERS, ...COST_LINK_HEADERS, ASSIGNMENT_IDS_HEADER],
  ];
  const stops = snapshot.stops ?? [];

  for (const cost of snapshot.costs) {
    const coupleNames = cost.assignedCoupleIds
      .map((id) => snapshot.couples.find((c) => c.id === id)?.name ?? id)
      .join(', ');

    costsAoa.push([
      cost.name,
      cost.currency,
      cost.value,
      cost.markupOverride ?? '',
      cost.splitType,
      coupleNames,
      cost.type ?? '',
      formatWhere(cost, stops),
      cost.date ?? '',
      cost.splitType === 'shared' ? '' : JSON.stringify(cost.assignedCoupleIds),
    ] as (string | number)[]);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(costsAoa), SHEET_COSTS);

  // ── Stops sheet (only when the trip has a route) ──
  if (stops.length > 0) {
    const stopsAoa: (string | number)[][] = [[...STOP_HEADERS]];
    stops.forEach((stop, i) => {
      stopsAoa.push([i + 1, stop.label, stop.code ?? '', stop.arriveDate ?? '', stop.departDate ?? '']);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(stopsAoa), SHEET_STOPS);
  }

  // ── Party sheet ──
  const partyAoa: (string | number)[][] = [
    ['Couples'],
    ['Name', 'Color Index', 'Icon Index', 'Sort Order', GROUP_ID_HEADER],
  ];

  for (const couple of snapshot.couples) {
    partyAoa.push([couple.name, couple.colorIndex, couple.iconIndex, couple.sortOrder, couple.id]);
  }

  partyAoa.push([]); // blank separator
  partyAoa.push(['Non-Paying Travellers']);
  partyAoa.push(['Label', 'Parent Group', PARENT_ID_HEADER]);

  for (const npt of snapshot.nonPayingTravellers) {
    const parentName = snapshot.couples.find((c) => c.id === npt.coupleId)?.name ?? '';
    partyAoa.push([npt.label, parentName, npt.coupleId]);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(partyAoa), SHEET_PARTY);

  return wb;
}
