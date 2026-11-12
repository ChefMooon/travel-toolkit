import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import type { TripSnapshot } from '@/store/types';
import { exportWorkbook } from '../exportWorkbook';
import { importWorkbook } from '../importWorkbook';
import { META_LABELS, SHEET_SUMMARY } from '../constants';
import { _resetIdCounter } from '../validate';

const { mockWriteFile } = vi.hoisted(() => ({ mockWriteFile: vi.fn() }));
vi.mock('xlsx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('xlsx')>()),
  writeFile: mockWriteFile,
}));

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  _resetIdCounter();
  mockWriteFile.mockReset();
});

const exchangeCurrencies = ['EUR', 'USD', 'GBP', 'MXN', 'JPY', 'CAD', 'AUD', 'SGD'];

function makeSnapshot(extraCurrencies: string[] = ['JPY', 'THB']): TripSnapshot {
  const couples = Array.from({ length: 8 }, (_, i) => ({
    id: `c${i + 1}`,
    name: `Group ${i + 1}`,
    colorIndex: (i % 10) + 1,
    iconIndex: (i % 10) + 1,
    sortOrder: i,
  }));
  const stops = Array.from({ length: 8 }, (_, i) => ({
    id: `s${i + 1}`,
    label: `Stop ${i + 1}`,
  }));

  return {
    tripId: '123456',
    tripName: 'Extra currencies',
    globalMarkup: 10,
    region: 'Europe',
    targetCurrency: 'EUR',
    couples,
    nonPayingTravellers: couples.map((couple, i) => ({
      id: `n${i + 1}`,
      label: `Child ${i + 1}`,
      coupleId: couple.id,
    })),
    costs: stops.map((stop, i) => ({
      id: `cost${i + 1}`,
      name: `Cost ${i + 1}`,
      currency: i === 0 ? 'JPY' : 'EUR',
      value: 10 + i,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [couples[i]!.id],
      sortOrder: i,
      type: null,
      location: { kind: 'stop', stopId: stop.id },
    })),
    stops,
    extraCurrencies,
    exchangeRates: exchangeCurrencies.map((currency, i) => ({
      currency,
      rateToUSD: 0.5 + i,
      isOverridden: i % 2 === 0,
    })),
  };
}

async function exportToWorkbook(snapshot: TripSnapshot, schema: 'single-sheet' | 'three-sheet') {
  await exportWorkbook(snapshot, {
    schema,
    source: { type: 'active' },
    namePreset: 'tripId',
    includeDate: false,
  });
  const calls = mockWriteFile.mock.calls;
  return calls[calls.length - 1]?.[0] as XLSX.WorkBook;
}

function toFile(wb: XLSX.WorkBook): File {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { arrayBuffer: async () => out } as unknown as File;
}

function sheetRows(wb: XLSX.WorkBook, sheetName: string): unknown[][] {
  return XLSX.utils.sheet_to_json(wb.Sheets[sheetName]!, { header: 1, defval: null });
}

function addThreeSheetExtraCurrencies(wb: XLSX.WorkBook, value: string): void {
  const rows = sheetRows(wb, SHEET_SUMMARY);
  const extraRow = rows.findIndex((row) => row[0] === 'Extra Currencies');
  if (extraRow >= 0) {
    rows[extraRow]![1] = value;
  } else {
    const endDateRow = rows.findIndex((row) => row[0] === 'Trip End Date');
    rows.splice(endDateRow + 1, 0, ['Extra Currencies', value]);
  }
  wb.Sheets[SHEET_SUMMARY] = XLSX.utils.aoa_to_sheet(rows);
}

function removeThreeSheetExtraCurrencies(wb: XLSX.WorkBook): void {
  const rows = sheetRows(wb, SHEET_SUMMARY).filter((row) => row[0] !== 'Extra Currencies');
  wb.Sheets[SHEET_SUMMARY] = XLSX.utils.aoa_to_sheet(rows);
}

function setExtraCurrencyValue(wb: XLSX.WorkBook, schema: 'single-sheet' | 'three-sheet', value: string): void {
  if (schema === 'single-sheet') {
    const sheet = wb.Sheets.Trip!;
    sheet.A10 = { t: 's', v: 'Extra Currencies' };
    sheet.B10 = { t: 's', v: value };
  } else {
    addThreeSheetExtraCurrencies(wb, value);
  }
}

describe('extra currencies workbook support', () => {
  it('round-trips extras through the single-sheet schema without damaging shared row 9 cells', async () => {
    const wb = await exportToWorkbook(makeSnapshot(), 'single-sheet');
    const rows = sheetRows(wb, 'Trip');
    const sharedRow = rows[9]!;

    expect(sharedRow.slice(0, 2)).toEqual(['Extra Currencies', 'JPY, THB']);
    expect(sharedRow.slice(3, 7)).toEqual(['Group 8', 8, 8, 7]);
    expect(sharedRow.slice(8, 10)).toEqual(['Child 8', 'Group 8']);
    expect(sharedRow.slice(11, 18)).toEqual(['Cost 8', 'EUR', 17, '', 'shared', 'Group 8', '']);
    expect(sharedRow.slice(19, 22)).toEqual(['SGD', 7.5, 'no']);
    expect(sharedRow[23]).toBe('Stop 8');
    expect(sharedRow.slice(26, 31)).toEqual([8, 'Stop 8', '', '', '']);

    const { snapshot, warnings } = await importWorkbook(toFile(wb));
    expect(snapshot.extraCurrencies).toEqual(['JPY', 'THB']);
    expect(snapshot.couples.map((couple) => couple.name)).toHaveLength(8);
    expect(snapshot.nonPayingTravellers).toHaveLength(8);
    expect(snapshot.costs).toHaveLength(8);
    expect(snapshot.stops).toHaveLength(8);
    expect(snapshot.costs[7]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![7]!.id });
    expect(warnings).toEqual([]);
  });

  it('round-trips extras through the three-sheet schema before the blank row and exchange rates', async () => {
    const wb = await exportToWorkbook(makeSnapshot(), 'three-sheet');
    const summaryRows = sheetRows(wb, SHEET_SUMMARY);
    const extraRow = summaryRows.findIndex((row) => row[0] === 'Extra Currencies');
    const blankRow = summaryRows.findIndex((row) => row.every((cell) => cell == null || cell === ''));
    const exchangeRatesRow = summaryRows.findIndex((row) => row[0] === 'Exchange Rates');

    expect(summaryRows[extraRow]!.slice(0, 2)).toEqual(['Extra Currencies', 'JPY, THB']);
    expect(extraRow).toBeGreaterThan(0);
    expect(blankRow).toBe(extraRow + 1 + META_LABELS.length);
    expect(exchangeRatesRow).toBe(blankRow + 1);

    const { snapshot, warnings } = await importWorkbook(toFile(wb));
    expect(snapshot.extraCurrencies).toEqual(['JPY', 'THB']);
    expect(snapshot.costs).toHaveLength(8);
    expect(snapshot.stops).toHaveLength(8);
    expect(warnings).toEqual([]);
  });

  it('omits empty extras without changing either workbook layout', async () => {
    const single = await exportToWorkbook(makeSnapshot([]), 'single-sheet');
    const singleRows = sheetRows(single, 'Trip');
    expect(singleRows.flat()).not.toContain('Extra Currencies');
    expect(singleRows[9]![3]).toBe('Group 8');
    expect(singleRows[9]![11]).toBe('Cost 8');

    const three = await exportToWorkbook(makeSnapshot([]), 'three-sheet');
    const summaryRows = sheetRows(three, SHEET_SUMMARY);
    expect(summaryRows.flat()).not.toContain('Extra Currencies');
    expect(summaryRows[7]?.[0]).toBe('Trip End Date');
    expect(summaryRows[8]?.[0]).toBe('Trip UUID');
    expect(summaryRows[8 + META_LABELS.length]!.every((cell) => cell == null || cell === '')).toBe(true);
    expect(summaryRows[9 + META_LABELS.length]?.[0]).toBe('Exchange Rates');
  });

  it.each(['single-sheet', 'three-sheet'] as const)('imports a legacy %s workbook without an extras row', async (schema) => {
    const wb = await exportToWorkbook(makeSnapshot(), schema);
    if (schema === 'single-sheet') {
      delete wb.Sheets.Trip!.A10;
      delete wb.Sheets.Trip!.B10;
    } else {
      removeThreeSheetExtraCurrencies(wb);
    }

    const { snapshot } = await importWorkbook(toFile(wb));
    expect(snapshot.extraCurrencies).toEqual([]);
  });

  it.each(['single-sheet', 'three-sheet'] as const)('normalizes valid %s extras and warns once for unsupported codes', async (schema) => {
    const wb = await exportToWorkbook(makeSnapshot(), schema);
    setExtraCurrencyValue(wb, schema, 'xyz, jpy, JPY, XYZ, , thb');

    const { snapshot, warnings } = await importWorkbook(toFile(wb));
    expect(snapshot.extraCurrencies).toEqual(['JPY', 'THB']);
    expect(warnings).toEqual(['Unsupported extra currencies were omitted: XYZ.']);
  });
});
