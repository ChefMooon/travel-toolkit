import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import { parseDateCell } from '../dateCell';
import { importWorkbook } from '../importWorkbook';
import { _resetIdCounter } from '../validate';
import { SHEET_STOPS, SHEET_COSTS } from '../constants';
import type { CostEntry, Stop } from '@/store/types';
import type { ExportableSnapshot } from '../types';

beforeEach(() => {
  _resetIdCounter();
});

const stops: Stop[] = [
  { id: 's1', label: 'London', code: 'LON', arriveDate: '2027-05-01', departDate: '2027-05-04' },
  { id: 's2', label: 'Paris', arriveDate: '2027-05-04', departDate: '2027-05-07' },
  { id: 's3', label: 'London', departDate: '2027-05-09' },
];

function cost(id: string, name: string, extra: Partial<CostEntry> = {}): CostEntry {
  return {
    id,
    name,
    currency: 'USD',
    value: 10,
    markupOverride: null,
    splitType: 'shared',
    assignedCoupleIds: [],
    sortOrder: 0,
    type: null,
    ...extra,
  };
}

function makeSnapshot(): ExportableSnapshot {
  return {
    tripId: '123456',
    tripName: 'Route',
    globalMarkup: 10,
    region: 'Europe',
    targetCurrency: 'USD',
    couples: [{ id: 'c1', name: 'A', colorIndex: 1, iconIndex: 1, sortOrder: 0 }],
    nonPayingTravellers: [],
    costs: [
      cost('k1', 'Whole trip', { location: { kind: 'trip' } }),
      cost('k2', 'Hotel', { location: { kind: 'stop', stopId: 's1' }, date: '2027-05-02' }),
      cost('k3', 'Hotel again', { location: { kind: 'stop', stopId: 's3' } }),
      cost('k4', 'Train', { location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } }),
      cost('k5', 'Loose'),
      cost('k6', 'Dangling', { location: { kind: 'stop', stopId: 'gone' } }),
    ],
    stops,
    exchangeRates: [],
    tripStartDate: '',
    tripEndDate: '',
  };
}

function toFile(wb: XLSX.WorkBook): File {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { arrayBuffer: async () => out } as unknown as File;
}

function expectRoundTrip(result: Awaited<ReturnType<typeof importWorkbook>>) {
  const { snapshot } = result;
  expect(snapshot.stops!.map((s) => [s.label, s.code, s.arriveDate, s.departDate])).toEqual([
    ['London', 'LON', '2027-05-01', '2027-05-04'],
    ['Paris', undefined, '2027-05-04', '2027-05-07'],
    ['London', undefined, undefined, '2027-05-09'],
  ]);
  const [a, b, c] = snapshot.stops!;
  expect(new Set([a!.id, b!.id, c!.id]).size).toBe(3);
  const byName = (n: string) => snapshot.costs.find((x) => x.name === n)!;
  expect(byName('Whole trip').location).toEqual({ kind: 'trip' });
  expect(byName('Hotel').location).toEqual({ kind: 'stop', stopId: a!.id });
  expect(byName('Hotel').date).toBe('2027-05-02');
  expect(byName('Hotel again').location).toEqual({ kind: 'stop', stopId: c!.id });
  expect(byName('Train').location).toEqual({ kind: 'leg', fromStopId: a!.id, toStopId: b!.id });
  expect('location' in byName('Loose')).toBe(false);
  expect('date' in byName('Loose')).toBe(false);
  expect('location' in byName('Dangling')).toBe(false);
  expect(result.droppedLinkCount).toBe(0);
}

describe('stops and cost links round trip', () => {
  it('three-sheet', async () => {
    const wb = buildThreeSheet(makeSnapshot(), XLSX);
    expect(wb.SheetNames).toContain(SHEET_STOPS);
    expectRoundTrip(await importWorkbook(toFile(wb)));
  });

  it('single-sheet', async () => {
    const wb = buildSingleSheet(makeSnapshot(), XLSX);
    expect(wb.SheetNames).toEqual(['Trip']);
    expectRoundTrip(await importWorkbook(toFile(wb)));
  });

  it('writes the documented layout', () => {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(buildSingleSheet(makeSnapshot(), XLSX).Sheets['Trip']!, {
      header: 1,
      defval: null,
    });
    expect(rows[0]![23]).toBe('Cost Links');
    expect(rows[1]!.slice(23, 25)).toEqual(['Where', 'Date']);
    expect(rows[2]![23]).toBe('Trip');
    expect(rows[3]![23]).toBe('Stop 1');
    expect(rows[3]![24]).toBe('2027-05-02');
    expect(rows[5]![23]).toBe('Leg 1-2');
    expect(rows[6]![23]).toBe('');
    expect(rows[7]![23]).toBe('');
    expect(rows[0]![26]).toBe('Stops');
    expect(rows[1]!.slice(26, 31)).toEqual(['Stop #', 'Label', 'Code', 'Arrive', 'Depart']);
    expect(rows[2]!.slice(26, 29)).toEqual([1, 'London', 'LON']);
    expect(rows[1]![25]).toBeNull();
    expect(rows[1]![18]).toBe('Assigned Group IDs');
    // existing blocks do not move
    expect(rows[0]![3]).toBe('Travelling Party');
    expect(rows[0]![8]).toBe('Non-Paying Travellers');
    expect(rows[0]![11]).toBe('Cost Ledger');
    expect(rows[0]![19]).toBe('Exchange Rates');
  });
});

describe('old-layout workbooks', () => {
  it('three-sheet without Stops sheet or link columns imports unassigned', async () => {
    const wb = buildThreeSheet(makeSnapshot(), XLSX);
    delete wb.Sheets[SHEET_STOPS];
    wb.SheetNames = wb.SheetNames.filter((n) => n !== SHEET_STOPS);
    const ws = wb.Sheets[SHEET_COSTS]!;
    for (const addr of Object.keys(ws)) {
      if (addr.startsWith('H') || addr.startsWith('I')) delete ws[addr];
    }
    ws['!ref'] = 'A1:J7';
    const result = await importWorkbook(toFile(wb));
    expect(result.snapshot.stops).toEqual([]);
    expect(result.snapshot.costs).toHaveLength(6);
    expect(result.snapshot.costs.every((c) => !('location' in c) && !('date' in c))).toBe(true);
    expect(result.droppedLinkCount).toBe(0);
  });

  it('single-sheet without the new blocks imports unassigned', async () => {
    const wb = buildSingleSheet(makeSnapshot(), XLSX);
    const ws = wb.Sheets['Trip']!;
    for (const addr of Object.keys(ws)) {
      if (addr.startsWith('!')) continue;
      const col = XLSX.utils.decode_cell(addr).c;
      if (col >= 23) delete ws[addr];
    }
    ws['!ref'] = 'A1:V9';
    const result = await importWorkbook(toFile(wb));
    expect(result.snapshot.stops).toEqual([]);
    expect(result.snapshot.costs.every((c) => !('location' in c) && !('date' in c))).toBe(true);
  });
});

describe('Where grammar, keys and degradation', () => {
  function threeSheetWith(
    whereCells: (string | null)[],
    stopRows: (string | number | null)[][],
    dates: (string | number | null)[] = [],
  ) {
    const snap = { ...makeSnapshot(), costs: whereCells.map((_, i) => cost(`k${i}`, `Cost ${i}`)) };
    const wb = buildThreeSheet(snap, XLSX);
    const costsAoa: unknown[][] = [
      ['Name', 'Currency', 'Amount', 'Markup', 'Split', 'Assigned To', 'Type', 'Where', 'Date', 'Assigned Group IDs'],
      ...whereCells.map((w, i) => [`Cost ${i}`, 'USD', 10, '', 'shared', '', '', w, dates[i] ?? null]),
    ];
    wb.Sheets[SHEET_COSTS] = XLSX.utils.aoa_to_sheet(costsAoa);
    wb.Sheets[SHEET_STOPS] = XLSX.utils.aoa_to_sheet([['Stop #', 'Label', 'Code', 'Arrive', 'Depart'], ...stopRows]);
    return wb;
  }

  it('accepts every form case-insensitively and uses the Stop # column', async () => {
    const wb = threeSheetWith(
      ['TRIP', 'stop 10', ' Leg 10-20 ', 'leg 20 - 10', null],
      [
        [10, 'Rome', '', '', ''],
        [20, 'Milan', '', '', ''],
      ],
    );
    const { snapshot, droppedLinkCount } = await importWorkbook(toFile(wb));
    const [rome, milan] = snapshot.stops!;
    expect(snapshot.costs[0]!.location).toEqual({ kind: 'trip' });
    expect(snapshot.costs[1]!.location).toEqual({ kind: 'stop', stopId: rome!.id });
    expect(snapshot.costs[2]!.location).toEqual({ kind: 'leg', fromStopId: rome!.id, toStopId: milan!.id });
    expect(snapshot.costs[3]!.location).toEqual({ kind: 'leg', fromStopId: milan!.id, toStopId: rome!.id });
    expect('location' in snapshot.costs[4]!).toBe(false);
    expect(droppedLinkCount).toBe(0);
  });

  it('falls back to row ordinal when Stop # is blank or not an integer', async () => {
    const wb = threeSheetWith(['Stop 1', 'Stop 2'], [
      [null, 'Rome', '', '', ''],
      ['x', 'Milan', '', '', ''],
    ]);
    const { snapshot } = await importWorkbook(toFile(wb));
    expect(snapshot.costs[0]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![0]!.id });
    expect(snapshot.costs[1]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![1]!.id });
  });

  it('degrades malformed, unresolved and same-stop references with a count and warnings', async () => {
    const wb = threeSheetWith(
      ['Stop 9', 'Leg 1-1', 'Leg 1-', 'Somewhere', 'Leg 1-9', 'Stop 1'],
      [[1, 'Rome', '', '', '']],
    );
    const { snapshot, warnings, droppedLinkCount } = await importWorkbook(toFile(wb));
    expect(droppedLinkCount).toBe(5);
    expect(snapshot.costs.slice(0, 5).every((c) => !('location' in c))).toBe(true);
    expect(snapshot.costs[5]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![0]!.id });
    expect(warnings.filter((w) => w.includes('unresolved location'))).toHaveLength(5);
  });

  it('maps only the first of duplicate Stop # values and stops at the first empty label', async () => {
    const wb = threeSheetWith(
      ['Stop 1'],
      [
        [1, 'Rome', '', '', ''],
        [1, 'Milan', '', '', ''],
        [3, '', '', '', ''],
        [4, 'After gap', '', '', ''],
      ],
    );
    const { snapshot, warnings } = await importWorkbook(toFile(wb));
    expect(snapshot.stops!.map((s) => s.label)).toEqual(['Rome', 'Milan']);
    expect(snapshot.costs[0]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![0]!.id });
    expect(warnings.some((w) => w.includes('Duplicate stop number'))).toBe(true);
  });

  it('truncates stops at the limit and degrades links to truncated stops', async () => {
    const rows = Array.from({ length: 32 }, (_, i) => [i + 1, `S${i + 1}`, '', '', ''] as (string | number)[]);
    const wb = threeSheetWith(['Stop 30', 'Stop 31'], rows);
    const { snapshot, warnings, droppedLinkCount } = await importWorkbook(toFile(wb));
    expect(snapshot.stops).toHaveLength(30);
    expect(snapshot.costs[0]!.location).toEqual({ kind: 'stop', stopId: snapshot.stops![29]!.id });
    expect('location' in snapshot.costs[1]!).toBe(false);
    expect(droppedLinkCount).toBe(1);
    expect(warnings.some((w) => w.includes('Stops truncated'))).toBe(true);
  });

  it('reads Excel serial dates for stops and cost overrides, and drops invalid ones', async () => {
    // 46143 = 2026-05-01
    const wb = threeSheetWith(
      ['Trip', 'Trip'],
      [[1, 'Rome', '', 46143, '2027-13-40']],
      [46144, 'soon'],
    );
    const { snapshot, warnings } = await importWorkbook(toFile(wb));
    expect(snapshot.stops![0]!.arriveDate).toBe('2026-05-01');
    expect('departDate' in snapshot.stops![0]!).toBe(false);
    expect(snapshot.costs[0]!.date).toBe('2026-05-02');
    expect('date' in snapshot.costs[1]!).toBe(false);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });
});

describe('parseDateCell', () => {
  it('handles text, serials, blanks and junk', () => {
    expect(parseDateCell('2027-02-28')).toBe('2027-02-28');
    expect(parseDateCell(' 2027-02-28 ')).toBe('2027-02-28');
    expect(parseDateCell(46143)).toBe('2026-05-01');
    expect(parseDateCell(null)).toBe('');
    expect(parseDateCell('  ')).toBe('');
    expect(parseDateCell('2027-02-30')).toBeNull();
    expect(parseDateCell('nope')).toBeNull();
    expect(parseDateCell(0)).toBeNull();
    expect(parseDateCell(true)).toBeNull();
  });
});
