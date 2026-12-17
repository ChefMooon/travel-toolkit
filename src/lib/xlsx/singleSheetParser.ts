import type { Couple, CostEntry, ExchangeRate, NonPayingTraveller, SplitType } from '@/store/types';
import type { ExportableSnapshot, RawCostLink, RawImport, RawStop } from './types';
import {
  SS_COST_COL,
  SS_COST_LINK_COL,
  SS_STOPS_COL,
  SS_EXCHANGE_COL,
  SS_NPT_COL,
  SS_PARTY_COL,
  SS_SECTION_DATA_START_ROW,
  SS_META_FIRST_ROW,
  SS_META_LAST_SCAN_ROW,
  META_LABELS,
} from './constants';

/**
 * Parse a single-sheet (v1) workbook into an ExportableSnapshot.
 *
 * Expected layout matches singleSheetBuilder output.
 */
export function parseSingleSheet(
  sheet: import('xlsx').WorkSheet,
  XLSX: typeof import('xlsx'),
): RawImport {
  const aoa: (string | number | boolean | null | undefined)[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: null,
  });

  const get = (row: number, col: number) => aoa[row]?.[col] ?? null;
  const str = (row: number, col: number) => {
    const v = get(row, col);
    return v != null ? String(v) : '';
  };

  // ── Metadata from A2:B7 ──
  const schemaVersion = str(1, 0) === 'schema' ? Number(get(1, 1)) : NaN;
  const tripId = str(2, 1);
  const tripName = str(3, 1);
  const globalMarkup = Number(get(4, 1)) || 66;
  const region = str(5, 1);
  const targetCurrency = str(6, 1);
  const tripStartDate = str(7, 1);
  const tripEndDate = str(8, 1);
  const extraCurrencies =
    str(9, 1) && str(9, 0) === 'Extra Currencies'
      ? str(9, 1).split(',').map((s) => s.trim()).filter(Boolean)
      : [];
  const rawMeta: NonNullable<RawImport['rawMeta']> = {};
  const metaLabelSet = new Set<string>(META_LABELS);
  for (let r = SS_META_FIRST_ROW; r <= Math.min(SS_META_LAST_SCAN_ROW, aoa.length - 1); r++) {
    const label = str(r, 0);
    if (metaLabelSet.has(label)) rawMeta[label as (typeof META_LABELS)[number]] = str(r, 1);
  }

  // ── Cost ledger from L3 downward ──
  const costs: Partial<CostEntry>[] = [];
  const rawCostLinks: RawCostLink[] = [];
  const rawAssignmentIds: unknown[] = [];
  for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
    const name = str(r, SS_COST_COL);
    if (!name) break; // end of cost data

    const assignedRaw = str(r, SS_COST_COL + 5);
    const assignedCoupleIds = assignedRaw
      ? assignedRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    costs.push({
      name: name || 'Cost',
      currency: str(r, SS_COST_COL + 1) || 'USD',
      value: Number(get(r, SS_COST_COL + 2)) || 0,
      markupOverride:
        get(r, SS_COST_COL + 3) != null && get(r, SS_COST_COL + 3) !== ''
          ? Number(get(r, SS_COST_COL + 3))
          : null,
      splitType: (str(r, SS_COST_COL + 4) || 'shared') as SplitType,
      assignedCoupleIds,
      type: str(r, SS_COST_COL + 6) || null,
    });
    rawAssignmentIds.push(get(r, SS_COST_COL + 7));
    rawCostLinks.push({ where: get(r, SS_COST_LINK_COL), dateCell: get(r, SS_COST_LINK_COL + 1) });
  }

  // ── Stops from AA3 downward (absent in older files) ──
  const rawStops: RawStop[] = [];
  for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
    const label = str(r, SS_STOPS_COL + 1).trim();
    if (!label) break;
    const n = get(r, SS_STOPS_COL);
    const num = typeof n === 'number' ? n : Number(String(n ?? '').trim());
    rawStops.push({
      key: String(n ?? '').trim() !== '' && Number.isInteger(num) ? String(num) : String(rawStops.length + 1),
      label,
      code: str(r, SS_STOPS_COL + 2),
      arrive: get(r, SS_STOPS_COL + 3),
      depart: get(r, SS_STOPS_COL + 4),
    });
  }

  // ── Travelling Party ──
  const couples: Partial<Couple>[] = [];
  const nonPayingTravellers: Partial<NonPayingTraveller>[] = [];
  const exchangeRates: Partial<ExchangeRate>[] = [];

  // Parse couples from D3+
  for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
    const name = str(r, SS_PARTY_COL);
    if (!name) break;
    couples.push({
      name,
      id: str(r, SS_PARTY_COL + 4),
      colorIndex: Number(get(r, SS_PARTY_COL + 1)) || 1,
      iconIndex: Number(get(r, SS_PARTY_COL + 2)) || 1,
      sortOrder: Number(get(r, SS_PARTY_COL + 3)) || couples.length,
    });
  }

  // Parse NPTs from I3+
  for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
    const label = str(r, SS_NPT_COL);
    if (!label) break;
    nonPayingTravellers.push({
      label,
      coupleId: str(r, SS_NPT_COL + (schemaVersion >= 3 ? 2 : 1)),
    });
  }

  // Parse exchange rates from T3+
  for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
    const currency = str(r, SS_EXCHANGE_COL);
    if (!currency) break;
    exchangeRates.push({
      currency,
      rateToUSD: Number(get(r, SS_EXCHANGE_COL + 1)) || 0,
      isOverridden: str(r, SS_EXCHANGE_COL + 2).toLowerCase() === 'yes',
    });
  }

  return {
    schemaVersion,
    rawMeta,
    identityHeaders: [str(1, SS_PARTY_COL + 4), str(1, SS_NPT_COL + 2), str(1, SS_COST_COL + 7)],
    orphanedIdentity: [[SS_PARTY_COL, SS_PARTY_COL + 4], [SS_NPT_COL, SS_NPT_COL + 2], [SS_COST_COL, SS_COST_COL + 7]].some(([primary, identity]) => {
      let ended = false;
      for (let r = SS_SECTION_DATA_START_ROW; r < aoa.length; r++) {
        if (!str(r, primary!)) ended = true;
        if (ended && str(r, identity!)) return true;
      }
      return false;
    }),
    rawAssignmentIds,
    tripId,
    tripName,
    globalMarkup,
    region: region as ExportableSnapshot['region'],
    targetCurrency,
    tripStartDate,
    tripEndDate,
    extraCurrencies,
    couples: couples as Couple[],
    nonPayingTravellers: nonPayingTravellers as NonPayingTraveller[],
    costs: costs as CostEntry[],
    exchangeRates: exchangeRates as ExchangeRate[],
    rawStops,
    rawCostLinks,
  };
}
