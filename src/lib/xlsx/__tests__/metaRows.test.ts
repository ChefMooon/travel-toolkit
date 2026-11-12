import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { TripSnapshot } from '@/store/types';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import { META_LABELS } from '../constants';

function snapshot(withMeta = true): TripSnapshot {
  return {
    tripId: '123456', tripName: 'Test', globalMarkup: 10, region: 'Europe', targetCurrency: 'EUR',
    couples: [{ id: 'c1', name: 'Group', colorIndex: 1, iconIndex: 1, sortOrder: 0 }],
    nonPayingTravellers: [], costs: [{ id: 'cost1', name: 'Cost', currency: 'EUR', value: 1, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0, type: null, location: { kind: 'trip' } }], stops: [{ id: 'stop1', label: 'Stop' }], exchangeRates: [
      { currency: 'AAA', rateToUSD: 1, isOverridden: false, fetchedAt: '2026-01-01T00:00:00.000Z', source: 'frankfurter', asOf: '2025-12-31' },
      { currency: 'BBB', rateToUSD: 2, isOverridden: false, fetchedAt: '2026-02-01T00:00:00.000Z', source: 'frankfurter', asOf: '2026-01-31' },
      { currency: 'CCC', rateToUSD: 3, isOverridden: true, fetchedAt: '2026-03-01T00:00:00.000Z', source: 'frankfurter', asOf: '2026-02-28' },
    ],
    ...(withMeta ? { meta: { uuid: 'uuid-1', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', revision: 3, schemaVersion: 2, forkedFrom: null } } : {}),
  };
}

function rows(sheet: XLSX.WorkSheet): unknown[][] {
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
}

describe('XLSX metadata rows', () => {
  it('single-sheet writes the nine labels in A10:B18', () => {
    const output = rows(buildSingleSheet(snapshot(), XLSX).Sheets.Trip!);
    expect(output.slice(10, 19).map((row) => row.slice(0, 2))).toEqual([
      ['Trip UUID', 'uuid-1'], ['Created At', '2025-01-01T00:00:00.000Z'],
      ['Updated At', '2026-01-01T00:00:00.000Z'], ['Revision', 3], ['Document Schema', 2],
      ['Forked From', ''], ['Rates Fetched At', '2026-02-01T00:00:00.000Z'],
      ['Rates Source', 'frankfurter'], ['Rates As Of', '2026-01-31'],
    ]);
  });

  it('single-sheet leaves row 9 and cells T:V, X:Y, AA:AE unchanged', () => {
    const output = rows(buildSingleSheet(snapshot(), XLSX).Sheets.Trip!);
    expect(output[0]![23]).toBe('Cost Links');
    expect(output[1]!.slice(19, 22)).toEqual(['Currency', 'Rate to USD', 'Overridden']);
    expect(output[0]!.slice(23, 25)).toEqual(['Cost Links', null]);
    expect(output[1]!.slice(23, 25)).toEqual(['Where', 'Date']);
    expect(output[0]!.slice(26, 31)).toEqual(['Stops', null, null, null, null]);
    expect(output[1]!.slice(26, 31)).toEqual(['Stop #', 'Label', 'Code', 'Arrive', 'Depart']);
    expect(output[9]!.slice(0, 2)).toEqual([null, null]);
  });

  it('three-sheet writes the nine rows before the blank row', () => {
    const output = rows(buildThreeSheet(snapshot(), XLSX).Sheets.Summary!);
    const first = output.findIndex((row) => row[0] === META_LABELS[0]);
    expect(output.slice(first, first + META_LABELS.length).map((row) => row[0])).toEqual([...META_LABELS]);
    expect(output[first + META_LABELS.length]!.every((cell) => cell == null || cell === '')).toBe(true);
  });

  it('provenance rows come from the non-overridden rate with the latest fetchedAt', () => {
    const output = rows(buildSingleSheet(snapshot(), XLSX).Sheets.Trip!);
    expect(output.slice(16, 19).map((row) => row[1])).toEqual([
      '2026-02-01T00:00:00.000Z', 'frankfurter', '2026-01-31',
    ]);
  });

  it('a snapshot without meta writes empty cells when no rate provenance exists', () => {
    const input = snapshot(false);
    input.exchangeRates = [];
    const output = rows(buildSingleSheet(input, XLSX).Sheets.Trip!);
    expect(output.slice(10, 19).map((row) => row.slice(0, 2))).toEqual(
      META_LABELS.map((label) => [label, '']),
    );
  });
});
