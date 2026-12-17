import type { Couple, CostEntry, ExchangeRate, NonPayingTraveller, SplitType } from '@/store/types';
import type { ExportableSnapshot, RawCostLink, RawImport, RawStop } from './types';
import { SHEET_SUMMARY, SHEET_COSTS, SHEET_PARTY, SHEET_STOPS, META_LABELS } from './constants';

/**
 * Parse a three-sheet (v2) workbook into an ExportableSnapshot.
 *
 * Expected sheets: Summary, Costs, Party.
 */
export function parseThreeSheet(
  wb: import('xlsx').WorkBook,
  XLSX: typeof import('xlsx'),
): RawImport {
  const toAoa = (name: string) => {
    const ws = wb.Sheets[name];
    if (!ws) return [];
    return XLSX.utils.sheet_to_json<(string | number | boolean | null | undefined)[]>(ws, {
      header: 1,
      defval: null,
    });
  };

  const summaryAoa = toAoa(SHEET_SUMMARY);
  const costsAoa = toAoa(SHEET_COSTS);
  const partyAoa = toAoa(SHEET_PARTY);
  const stopsAoa = toAoa(SHEET_STOPS); // absent in older files

  const str = (aoa: typeof summaryAoa, r: number, c: number) => {
    const v = aoa[r]?.[c];
    return v != null ? String(v) : '';
  };
  const num = (aoa: typeof summaryAoa, r: number, c: number) => {
    const v = aoa[r]?.[c];
    return v != null ? Number(v) : NaN;
  };

  // ── Summary sheet metadata ──
  // Row layout: [key, value] pairs, then blank row, then "Exchange Rates" header, then rate rows
  const meta: Record<string, string> = {};
  let erStartRow = -1;

  for (let r = 0; r < summaryAoa.length; r++) {
    const key = str(summaryAoa, r, 0);
    if (key === 'Exchange Rates') {
      erStartRow = r;
      break;
    }
    if (key) {
      meta[key] = str(summaryAoa, r, 1);
    }
  }

  const tripId = meta['Trip ID'] ?? '';
  const tripName = meta['Trip Name'] ?? '';
  const globalMarkup = Number(meta['Global Markup']) || 66;
  const region = meta['Region'] ?? 'Europe';
  const targetCurrency = meta['Trip Currency'] ?? 'USD';
  const tripStartDate = meta['Trip Start Date'] ?? '';
  const tripEndDate = meta['Trip End Date'] ?? '';
  const extraCurrencies = meta['Extra Currencies']
    ? meta['Extra Currencies'].split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const rawMeta: NonNullable<RawImport['rawMeta']> = {};
  for (const label of META_LABELS) {
    if (label in meta) rawMeta[label] = meta[label]!;
  }

  // Exchange rates from summary sheet
  const exchangeRates: Partial<ExchangeRate>[] = [];
  if (erStartRow >= 0) {
    // Skip the "Exchange Rates" label and header row
    for (let r = erStartRow + 2; r < summaryAoa.length; r++) {
      const currency = str(summaryAoa, r, 0);
      if (!currency) break;
      exchangeRates.push({
        currency,
        rateToUSD: num(summaryAoa, r, 1) || 0,
        isOverridden: str(summaryAoa, r, 2).toLowerCase() === 'yes',
      });
    }
  }

  // ── Costs sheet ──
  // Row 0 = headers, data from row 1
  const costs: Partial<CostEntry>[] = [];
  const rawCostLinks: RawCostLink[] = [];
  const rawAssignmentIds: unknown[] = [];
  for (let r = 1; r < costsAoa.length; r++) {
    const name = str(costsAoa, r, 0);
    if (!name) break;

    const assignedRaw = str(costsAoa, r, 5);
    const assignedCoupleIds = assignedRaw
      ? assignedRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    costs.push({
      name,
      currency: str(costsAoa, r, 1) || 'USD',
      value: num(costsAoa, r, 2) || 0,
      markupOverride: str(costsAoa, r, 3) !== '' ? num(costsAoa, r, 3) : null,
      splitType: (str(costsAoa, r, 4) || 'shared') as SplitType,
      assignedCoupleIds,
      type: str(costsAoa, r, 6) || null,
    });
    rawAssignmentIds.push(costsAoa[r]?.[9] ?? null);
    rawCostLinks.push({ where: costsAoa[r]?.[7] ?? null, dateCell: costsAoa[r]?.[8] ?? null });
  }

  // ── Stops sheet ── (row 0 = headers; stops at the first empty label)
  const rawStops: RawStop[] = [];
  for (let r = 1; r < stopsAoa.length; r++) {
    const label = str(stopsAoa, r, 1).trim();
    if (!label) break;
    const n = stopsAoa[r]?.[0];
    const num = typeof n === 'number' ? n : Number(String(n ?? '').trim());
    rawStops.push({
      key: String(n ?? '').trim() !== '' && Number.isInteger(num) ? String(num) : String(r),
      label,
      code: str(stopsAoa, r, 2),
      arrive: stopsAoa[r]?.[3] ?? null,
      depart: stopsAoa[r]?.[4] ?? null,
    });
  }

  // ── Party sheet ──
  // "Couples" label, then header row, then couple data
  // Then blank, "Non-Paying Travellers" label, header row, then NPT data
  const couples: Partial<Couple>[] = [];
  const nonPayingTravellers: Partial<NonPayingTraveller>[] = [];

  let nptLabelRow = -1;
  for (let r = 0; r < partyAoa.length; r++) {
    if (str(partyAoa, r, 0) === 'Non-Paying Travellers') {
      nptLabelRow = r;
      break;
    }
  }

  // Couples start at row 2 (after "Couples" label and header)
  const coupleEndRow = nptLabelRow >= 0 ? nptLabelRow : partyAoa.length;
  for (let r = 2; r < coupleEndRow; r++) {
    const name = str(partyAoa, r, 0);
    if (!name) break;
    couples.push({
      name,
      id: str(partyAoa, r, 4),
      colorIndex: num(partyAoa, r, 1) || 1,
      iconIndex: num(partyAoa, r, 2) || 1,
      sortOrder: num(partyAoa, r, 3) || couples.length,
    });
  }

  // NPTs
  if (nptLabelRow >= 0) {
    for (let r = nptLabelRow + 2; r < partyAoa.length; r++) {
      const label = str(partyAoa, r, 0);
      if (!label) break;
      nonPayingTravellers.push({
        label,
        coupleId: str(partyAoa, r, Number(meta['schema']) >= 3 ? 2 : 1), // parent group name — resolved in validate step
      });
    }
  }

  return {
    schemaVersion: Number(meta['schema']),
    rawMeta,
    identityHeaders: [str(partyAoa, 1, 4), str(partyAoa, nptLabelRow + 1, 2), str(costsAoa, 0, 9)],
    orphanedIdentity: (() => {
      const orphan = (aoa: typeof summaryAoa, start: number, end: number, idCol: number) => {
        let ended = false;
        for (let r = start; r < end; r++) {
          if (!str(aoa, r, 0)) ended = true;
          if (ended && str(aoa, r, idCol)) return true;
        }
        return false;
      };
      return orphan(costsAoa, 1, costsAoa.length, 9)
        || orphan(partyAoa, 2, coupleEndRow, 4)
        || (nptLabelRow >= 0 && orphan(partyAoa, nptLabelRow + 2, partyAoa.length, 2));
    })(),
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
