import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import { importWorkbook } from '../importWorkbook';
import { META_LABELS, SHEET_SUMMARY } from '../constants';
import type { ExportSchema, ExportableSnapshot } from '../types';
import { _resetIdCounter } from '../validate';

const uuid = 'd9b978c2-23ba-4a62-99c1-aa271d327c16';
const sourceUuid = '2e167bb5-17c9-42e7-81c8-0cbf0d224269';

function makeSnapshot(): ExportableSnapshot {
  return {
    tripId: '654321', tripName: 'Metadata trip', globalMarkup: 40, region: 'Asia', targetCurrency: 'JPY',
    tripStartDate: '2027-02-28', tripEndDate: '2027-03-01', couples: [], nonPayingTravellers: [],
    stops: [{ id: 'stop1', label: 'Tokyo' }],
    costs: [{ id: 'cost1', name: 'Hotel', currency: 'JPY', value: 100, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0, type: null, location: { kind: 'trip' }, date: '2027-02-28' }],
    exchangeRates: [
      { currency: 'JPY', rateToUSD: 0.0067, isOverridden: false, fetchedAt: '2026-11-10T12:00:00.000Z', source: 'frankfurter', asOf: '2026-11-10' },
      { currency: 'EUR', rateToUSD: 1.1, isOverridden: true },
    ],
    meta: { uuid, createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-11-10T12:00:00.000Z', revision: 7, schemaVersion: 2, forkedFrom: sourceUuid },
  };
}

function build(schema: ExportSchema, snapshot: ExportableSnapshot) {
  return schema === 'single-sheet' ? buildSingleSheet(snapshot, XLSX) : buildThreeSheet(snapshot, XLSX);
}

function makeFile(wb: XLSX.WorkBook): File {
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { arrayBuffer: async () => bytes } as File;
}

function setMetaCell(wb: XLSX.WorkBook, schema: ExportSchema, label: string, value: string | number): void {
  if (schema === 'single-sheet') {
    const sheet = wb.Sheets['Trip']!;
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null });
    const row = aoa.findIndex((cells) => cells[0] === label);
    if (row >= 0) sheet[`B${row + 1}`] = { t: typeof value === 'number' ? 'n' : 's', v: value };
  } else {
    const sheet = wb.Sheets[SHEET_SUMMARY]!;
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null });
    const row = aoa.findIndex((cells) => cells[0] === label);
    if (row >= 0) sheet[`B${row + 1}`] = { t: typeof value === 'number' ? 'n' : 's', v: value };
  }
}

function setWorkbookSchema(wb: XLSX.WorkBook, schema: ExportSchema, version: number | undefined): void {
  const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : SHEET_SUMMARY]!;
  if (version === undefined) {
    delete sheet[schema === 'single-sheet' ? 'B2' : 'B1'];
  } else {
    sheet[schema === 'single-sheet' ? 'B2' : 'B1'] = { t: 'n', v: version };
  }
}

function removeV2Meta(wb: XLSX.WorkBook, schema: ExportSchema): void {
  if (schema === 'single-sheet') {
    const sheet = wb.Sheets['Trip']!;
    for (const row of Array.from({ length: 31 }, (_, i) => i + 11)) {
      delete sheet[`A${row}`];
      delete sheet[`B${row}`];
    }
  } else {
    const sheet = wb.Sheets[SHEET_SUMMARY]!;
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null });
    for (let row = 0; row < aoa.length; row++) {
      if (META_LABELS.includes(aoa[row]?.[0] as (typeof META_LABELS)[number])) {
        delete sheet[`A${row + 1}`];
        delete sheet[`B${row + 1}`];
      }
    }
  }
}

beforeEach(() => _resetIdCounter());

describe.each(['single-sheet', 'three-sheet'] as const)('%s XLSX metadata import', (schema) => {
  it('round trip keeps uuid createdAt updatedAt revision forkedFrom and rate provenance', async () => {
    const result = await importWorkbook(makeFile(build(schema, makeSnapshot())));
    expect(result.snapshot.meta).toMatchObject({ uuid, createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-11-10T12:00:00.000Z', revision: 7, forkedFrom: sourceUuid });
    expect(result.snapshot.exchangeRates[0]).toMatchObject({ fetchedAt: '2026-11-10T12:00:00.000Z', source: 'frankfurter', asOf: '2026-11-10' });
    expect(result.snapshot.exchangeRates[1]).not.toHaveProperty('fetchedAt');
  });

  it.each([1, undefined])('an inline v1-layout workbook without metadata rows (schema %s) imports with a new uuid and unknown provenance', async (version) => {
    const wb = build(schema, makeSnapshot());
    removeV2Meta(wb, schema);
    setWorkbookSchema(wb, schema, version);
    if (schema === 'single-sheet') {
      for (const address of ['H2', 'K2', 'S2']) delete wb.Sheets['Trip']![address];
    } else {
      delete wb.Sheets['Party']!['E2'];
      delete wb.Sheets['Party']!['C5'];
      delete wb.Sheets['Costs']!['J1'];
    }
    const result = await importWorkbook(makeFile(wb));
    expect(result.snapshot.meta?.uuid).not.toBe(uuid);
    expect(result.snapshot.meta?.uuid).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('fetchedAt');
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('source');
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('asOf');
  });

  it('an invalid uuid cell gives a new uuid plus a warning', async () => {
    const wb = build(schema, makeSnapshot());
    setMetaCell(wb, schema, 'Trip UUID', 'not-a-uuid');
    const result = await importWorkbook(makeFile(wb));
    expect(result.snapshot.meta?.uuid).not.toBe('not-a-uuid');
    expect(result.warnings).toContain('Invalid trip UUID in the file was replaced with a new one.');
  });

  it('schema 4 imports with a warning', async () => {
    const wb = build(schema, makeSnapshot());
    setWorkbookSchema(wb, schema, 4);
    const result = await importWorkbook(makeFile(wb));
    expect(result.warnings).toContain('Workbook schema 4 is newer than supported (3); imported best-effort.');
  });

  it('a Document Schema above 2 is set to 2 with a warning', async () => {
    const wb = build(schema, makeSnapshot());
    setMetaCell(wb, schema, 'Document Schema', 3);
    const result = await importWorkbook(makeFile(wb));
    expect(result.snapshot.meta?.schemaVersion).toBe(2);
    expect(result.warnings).toContain('Document schema 3 is newer than supported (2); imported best-effort.');
  });

  it('invalid provenance cells are ignored', async () => {
    const wb = build(schema, makeSnapshot());
    setMetaCell(wb, schema, 'Rates Fetched At', 'yesterday');
    setMetaCell(wb, schema, 'Rates Source', 'unknown');
    setMetaCell(wb, schema, 'Rates As Of', '2026-02-30');
    const result = await importWorkbook(makeFile(wb));
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('fetchedAt');
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('source');
    expect(result.snapshot.exchangeRates[0]).not.toHaveProperty('asOf');
  });

  it('T:V and X column positions are unchanged', () => {
    const wb = build(schema, makeSnapshot());
    if (schema === 'single-sheet') {
      const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets['Trip']!, { header: 1, defval: null });
      expect(rows[0]?.[19]).toBe('Exchange Rates');
      expect(rows[1]?.slice(19, 22)).toEqual(['Currency', 'Rate to USD', 'Overridden']);
      expect(rows[0]?.[23]).toBe('Cost Links');
      expect(rows[1]?.slice(23, 25)).toEqual(['Where', 'Date']);
    }
  });
});
