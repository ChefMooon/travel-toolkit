import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSummary, getTripTotal } from '@/lib/calculations';
import type { TripSnapshot } from '@/store/types';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import { importWorkbook } from '../importWorkbook';
import { parseSingleSheet } from '../singleSheetParser';
import type { ExportSchema } from '../types';
import { _resetIdCounter, WorkbookIdentityError } from '../validate';
import { useDisclosureStore } from '@/store/disclosureStore';

const uuid = 'd9b978c2-23ba-4a62-99c1-aa271d327c16';
const sourceUuid = '2e167bb5-17c9-42e7-81c8-0cbf0d224269';

function makeSnapshot(): TripSnapshot {
  return {
    tripId: '314159',
    tripName: 'Complete round trip',
    globalMarkup: 12.5,
    region: 'Europe',
    targetCurrency: 'EUR',
    tripStartDate: '2027-04-01',
    tripEndDate: '2027-04-12',
    couples: [
      { id: 'c1', name: 'North Star', colorIndex: 8, iconIndex: 3, sortOrder: 0 },
      { id: 'c2', name: 'Open Road', colorIndex: 2, iconIndex: 7, sortOrder: 1 },
      { id: 'c3', name: 'Custom group', colorIndex: 10, iconIndex: 9, sortOrder: 2 },
    ],
    nonPayingTravellers: [
      { id: 'n1', label: 'Child One', coupleId: 'c1' },
      { id: 'n2', label: 'Child Two', coupleId: 'c3' },
    ],
    costs: [
      { id: 'cost1', name: 'Shared hotel', currency: 'EUR', value: 240, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0, type: 'accommodation', location: { kind: 'trip' }, date: '2027-04-02' },
      { id: 'cost2', name: 'Subset tour', currency: 'GBP', value: 80, markupOverride: 5, splitType: 'subset', assignedCoupleIds: ['c1', 'c3'], sortOrder: 1, type: 'tours', location: { kind: 'stop', stopId: 's2' }, date: '2027-04-06' },
      { id: 'cost3', name: 'Solo train', currency: 'EUR', value: 45, markupOverride: null, splitType: 'individual', assignedCoupleIds: ['c2'], sortOrder: 2, type: 'trains', location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } },
      { id: 'cost4', name: 'Unassigned food', currency: 'EUR', value: 32, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 3, type: null },
    ],
    stops: [
      { id: 's1', label: 'London', code: 'LON', arriveDate: '2027-04-01', departDate: '2027-04-05' },
      { id: 's2', label: 'Paris', code: 'PAR', arriveDate: '2027-04-05', departDate: '2027-04-12' },
    ],
    extraCurrencies: ['JPY', 'THB'],
    exchangeRates: [
      { currency: 'EUR', rateToUSD: 1.08, isOverridden: false, fetchedAt: '2026-11-10T12:00:00.000Z', source: 'frankfurter', asOf: '2026-11-10' },
      { currency: 'GBP', rateToUSD: 1.27, isOverridden: true },
      { currency: 'JPY', rateToUSD: 0.0067, isOverridden: false },
      { currency: 'THB', rateToUSD: 0.029, isOverridden: false },
      { currency: 'USD', rateToUSD: 1, isOverridden: false },
    ],
    meta: { uuid, createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-11-10T12:00:00.000Z', revision: 7, schemaVersion: 2, forkedFrom: sourceUuid },
  };
}

function build(schema: ExportSchema, snapshot: TripSnapshot): XLSX.WorkBook {
  return schema === 'single-sheet' ? buildSingleSheet(snapshot, XLSX) : buildThreeSheet(snapshot, XLSX);
}

function toFile(workbook: XLSX.WorkBook): File {
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { arrayBuffer: async () => bytes } as File;
}

function pathsDiffer(expected: unknown, actual: unknown, path = ''): string[] {
  if (Object.is(expected, actual)) return [];
  if (expected === null || actual === null || typeof expected !== 'object' || typeof actual !== 'object') {
    return [path || '<root>'];
  }
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].flatMap((key) => pathsDiffer(
    (expected as Record<string, unknown>)[key],
    (actual as Record<string, unknown>)[key],
    path ? `${path}.${key}` : key,
  ));
}

function tripTotal(snapshot: TripSnapshot): number | null {
  return getTripTotal(buildSummary(
    snapshot.couples,
    snapshot.costs,
    snapshot.globalMarkup,
    snapshot.exchangeRates,
    snapshot.targetCurrency,
  ));
}

function normalizeGeneratedIds(original: TripSnapshot, imported: TripSnapshot): TripSnapshot {
  const coupleIds = new Map(original.couples.map((couple, index) => [couple.id, imported.couples[index]!.id]));
  const stopIds = new Map((original.stops ?? []).map((stop, index) => [stop.id, imported.stops![index]!.id]));
  return {
    ...original,
    couples: original.couples.map((couple, index) => ({ ...couple, id: imported.couples[index]!.id })),
    nonPayingTravellers: original.nonPayingTravellers.map((traveller, index) => ({
      ...traveller,
      id: imported.nonPayingTravellers[index]!.id,
      coupleId: coupleIds.get(traveller.coupleId)!,
    })),
    stops: (original.stops ?? []).map((stop, index) => ({ ...stop, id: imported.stops![index]!.id })),
    costs: original.costs.map((cost, index) => ({
      ...cost,
      id: imported.costs[index]!.id,
      assignedCoupleIds: cost.assignedCoupleIds.map((id) => coupleIds.get(id)!),
      ...(cost.location?.kind === 'stop' ? { location: { kind: 'stop' as const, stopId: stopIds.get(cost.location.stopId)! } } : {}),
      ...(cost.location?.kind === 'leg' ? { location: { kind: 'leg' as const, fromStopId: stopIds.get(cost.location.fromStopId)!, toStopId: stopIds.get(cost.location.toStopId)! } } : {}),
    })),
    // Workbook metadata stores provenance for the fetched-rate set, then applies it to each
    // non-overridden rate during import.
    exchangeRates: original.exchangeRates.map((rate, index) => index === 0 || rate.isOverridden
      ? rate
      : { ...rate, fetchedAt: original.exchangeRates[0]!.fetchedAt, source: original.exchangeRates[0]!.source, asOf: original.exchangeRates[0]!.asOf }),
  };
}

beforeEach(() => _resetIdCounter());

describe.each(['single-sheet', 'three-sheet'] as const)('%s complete workbook round trip', (schema) => {
  it('preserves exported trip data and computed totals', async () => {
    const original = makeSnapshot();
    const { snapshot: imported, warnings } = await importWorkbook(toFile(build(schema, original)));

    // The import validator intentionally writes the current document schema version.
    const normalizedOriginal = normalizeGeneratedIds(original, imported);
    const differingPaths = pathsDiffer(normalizedOriginal, imported);
    expect(differingPaths, `Differing trip data paths: ${differingPaths.join(', ')}`).toEqual([]);
    expect(tripTotal(imported)).toBe(tripTotal(original));
    expect(warnings).toEqual([]);
  });
});


describe.each(['single-sheet', 'three-sheet'] as const)('%s group disclosure round trip (schema 3, same device)', (schema) => {
  afterEach(() => {
    useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
    localStorage.clear();
  });

  it('keeps a group id so its collapsed choice still applies after import', async () => {
    const source = makeSnapshot();
    useDisclosureStore.getState().setGroupOpen('c2', false);
    const imported = (await importWorkbook(toFile(build(schema, source)))).snapshot;
    expect(imported.couples.map((couple) => couple.id)).toEqual(['c1', 'c2', 'c3']);
    const choices = useDisclosureStore.getState().groups;
    const choiceFor = (id: string) => choices.find((group) => group.id === id)?.open ?? true;
    expect(choiceFor(imported.couples[1]!.id)).toBe(false);
    expect(choiceFor(imported.couples[0]!.id)).toBe(true);
  });
});

describe.each(['single-sheet', 'three-sheet'] as const)('%s identity', (schema) => {
  it('keeps duplicate and comma-containing names bound to IDs', async () => {
    const source = makeSnapshot();
    source.couples[0]!.name = 'A, B';
    source.couples[1]!.name = 'A';
    source.couples[2]!.name = 'B';
    source.couples.push({ ...source.couples[1]!, id: 'c4', name: 'A' });
    const imported = (await importWorkbook(toFile(build(schema, source)))).snapshot;
    expect(imported.couples.map(c => c.name)).toEqual(['A, B', 'A', 'B', 'A']);
    expect(imported.costs[1]!.assignedCoupleIds).toEqual(['c1', 'c3']);
    expect(imported.nonPayingTravellers[0]!.coupleId).toBe('c1');
    expect(tripTotal(imported)).toBe(tripTotal(source));
  });
});


describe.each(['single-sheet', 'three-sheet'] as const)('%s identity validation', (schema) => {
  function workbook() { return build(schema, makeSnapshot()); }
  function cell(wb: XLSX.WorkBook, kind: 'group' | 'parent' | 'assignment' | 'marker', row: number, value: string | number | null) {
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : kind === 'marker' ? 'Summary' : kind === 'assignment' ? 'Costs' : 'Party']!;
    const address = schema === 'single-sheet'
      ? `${{ group: 'H', parent: 'K', assignment: 'S', marker: 'B' }[kind]}${kind === 'marker' ? 2 : row}`
      : `${{ group: 'E', parent: 'C', assignment: 'J', marker: 'B' }[kind]}${kind === 'marker' ? 1 : row}`;
    if (value === null) delete sheet[address];
    else sheet[address] = { t: typeof value === 'number' ? 'n' : 's', v: value };
  }
  const groupRow = schema === 'single-sheet' ? 3 : 3;
  const costRow = schema === 'single-sheet' ? 4 : 3;
  const parentRow = schema === 'single-sheet' ? 3 : 8;
  it.each(['oops', '{}', '[1]', '[\"missing\"]', '[\"c1\",\"c1\"]', '[]'])('rejects invalid subset IDs %s', async (value) => {
    const wb = workbook(); cell(wb, 'assignment', costRow, value);
    await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
  });
  it('rejects duplicate or missing groups and dangling parent', async () => {
    for (const change of [(wb: XLSX.WorkBook) => cell(wb, 'group', groupRow, null), (wb: XLSX.WorkBook) => cell(wb, 'group', groupRow, 'c2'), (wb: XLSX.WorkBook) => cell(wb, 'parent', parentRow, 'missing')]) {
      const wb = workbook(); change(wb);
      await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
    }
  });
  it('rejects a missing marker or identity header, including future versions', async () => {
    for (const future of [false, true]) {
      const wb = workbook();
      if (future) { cell(wb, 'marker', 0, 4); cell(wb, 'group', 2, null); }
      else cell(wb, 'marker', 0, null);
      await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
    }
  });
  it('accepts blank and [] shared IDs and ignores edited visible names', async () => {
    for (const value of ['', '[]']) {
      const wb = workbook();
      cell(wb, 'assignment', schema === 'single-sheet' ? 3 : 2, value);
      const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Costs']!;
      sheet[schema === 'single-sheet' ? 'Q4' : 'F3'] = { t: 's', v: 'Edited, display' };
      const result = await importWorkbook(toFile(wb));
      expect(result.snapshot.costs[1]!.assignedCoupleIds).toEqual(['c1', 'c3']);
    }
  });
});


describe.each(['single-sheet', 'three-sheet'] as const)('%s row sorting and legacy imports', (schema) => {
  it('keeps identities with reordered full section rows', async () => {
    const source = makeSnapshot();
    source.couples[1]!.name = source.couples[0]!.name;
    const wb = build(schema, source);
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Party']!;
    const start = schema === 'single-sheet' ? 4 : 1;
    const end = schema === 'single-sheet' ? 8 : 5;
    for (let c = start; c <= end; c++) {
      const a = XLSX.utils.encode_cell({ r: 2, c: c - 1 });
      const b = XLSX.utils.encode_cell({ r: 3, c: c - 1 });
      const x = sheet[a]; sheet[a] = sheet[b]!; sheet[b] = x!;
    }
    const imported = (await importWorkbook(toFile(wb))).snapshot;
    expect(imported.couples.map((c) => c.id)).toEqual(['c2', 'c1', 'c3']);
    expect(imported.costs[1]!.assignedCoupleIds).toEqual(['c1', 'c3']);
    expect(imported.nonPayingTravellers[0]!.coupleId).toBe('c1');
    expect(tripTotal(imported)).toBe(tripTotal(source));
  });
  it.each([1, 2, undefined])('imports unambiguous legacy schema %s and rejects ambiguous names', async (version) => {
    const legacy = (duplicate: boolean) => {
      const source = makeSnapshot();
      if (duplicate) source.couples[1]!.name = source.couples[0]!.name;
      const wb = build(schema, source);
      const marker = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Summary']!;
      const address = schema === 'single-sheet' ? 'B2' : 'B1';
      if (version === undefined) delete marker[address]; else marker[address] = { t: 'n', v: version };
      if (schema === 'single-sheet') {
        for (const col of ['H', 'K', 'S']) delete wb.Sheets['Trip']![`${col}2`];
      } else {
        delete wb.Sheets['Party']!['E2']; delete wb.Sheets['Party']!['C8']; delete wb.Sheets['Costs']!['J1'];
      }
      return wb;
    };
    expect((await importWorkbook(toFile(legacy(false)))).snapshot.costs[1]!.assignedCoupleIds).toHaveLength(2);
    const error = await importWorkbook(toFile(legacy(true))).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(WorkbookIdentityError);
    expect(error).toMatchObject({ kind: 'legacy-ambiguity', message: expect.stringContaining('Reopen the source trip') });
  });
});


describe.each(['single-sheet', 'three-sheet'] as const)('%s orphan and reordered records', (schema) => {
  const addr = (col: number, row: number) => XLSX.utils.encode_cell({ c: col, r: row });
  it.each(['group', 'parent', 'cost'])('rejects orphaned %s identity cells', async (kind) => {
    const wb = build(schema, makeSnapshot());
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : kind === 'cost' ? 'Costs' : 'Party']!;
    const row = schema === 'single-sheet' ? (kind === 'cost' ? 3 : 2) : kind === 'parent' ? 8 : kind === 'cost' ? 2 : 2;
    const col = schema === 'single-sheet' ? ({ group: 3, parent: 8, cost: 11 } as const)[kind as 'group' | 'parent' | 'cost'] : 0;
    delete sheet[addr(col, row)];
    await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
  });
  it('keeps child and cost assignments after their complete rows are reordered', async () => {
    const source = makeSnapshot();
    const wb = build(schema, source);
    const swap = (sheet: XLSX.WorkSheet, rowA: number, rowB: number, first: number, last: number) => {
      for (let col = first; col <= last; col++) {
        const a = addr(col, rowA), b = addr(col, rowB), old = sheet[a];
        if (sheet[b]) sheet[a] = sheet[b]!; else delete sheet[a];
        if (old) sheet[b] = old; else delete sheet[b];
      }
    };
    if (schema === 'single-sheet') {
      swap(wb.Sheets['Trip']!, 2, 3, 8, 10);
      swap(wb.Sheets['Trip']!, 3, 4, 11, 18);
      swap(wb.Sheets['Trip']!, 3, 4, 23, 24);
    } else {
      swap(wb.Sheets['Party']!, 8, 9, 0, 2);
      swap(wb.Sheets['Costs']!, 2, 3, 0, 9);
    }
    const result = (await importWorkbook(toFile(wb))).snapshot;
    expect(result.nonPayingTravellers.map((n) => [n.label, n.coupleId])).toEqual([['Child Two', 'c3'], ['Child One', 'c1']]);
    expect(result.costs.find((c) => c.name === 'Subset tour')!.assignedCoupleIds).toEqual(['c1', 'c3']);
    expect(result.costs.find((c) => c.name === 'Solo train')!.assignedCoupleIds).toEqual(['c2']);
    expect(tripTotal(result)).toBe(tripTotal(source));
  });
  it.each(['[]', '["c1","c2"]'])('rejects incorrect individual cardinality %s', async (value) => {
    const wb = build(schema, makeSnapshot());
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Costs']!;
    sheet[schema === 'single-sheet' ? 'S5' : 'J4'] = { t: 's', v: value };
    await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
  });
  it('rejects assigned shared costs', async () => {
    const wb = build(schema, makeSnapshot());
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Costs']!;
    sheet[schema === 'single-sheet' ? 'S3' : 'J2'] = { t: 's', v: '["c1"]' };
    await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
  });
  it('rejects an assignment when an invalid split normalizes to shared', async () => {
    const wb = build(schema, makeSnapshot());
    const sheet = wb.Sheets[schema === 'single-sheet' ? 'Trip' : 'Costs']!;
    sheet[schema === 'single-sheet' ? 'P3' : 'E2'] = { t: 's', v: 'custom' };
    sheet[schema === 'single-sheet' ? 'S3' : 'J2'] = { t: 's', v: '["c1"]' };
    await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
  });
});

it('treats a stripped single-sheet marker as legacy for parent lookup and rejects identity headers', async () => {
  const wb = build('single-sheet', makeSnapshot());
  const sheet = wb.Sheets['Trip']!;
  sheet.A2 = { t: 's', v: 'removed' };
  expect(parseSingleSheet(sheet, XLSX).nonPayingTravellers![0]!.coupleId).toBe('North Star');
  await expect(importWorkbook(toFile(wb))).rejects.toMatchObject({ kind: 'invalid-identity' });
});
