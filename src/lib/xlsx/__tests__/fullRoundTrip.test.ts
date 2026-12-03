import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSummary, getTripTotal } from '@/lib/calculations';
import type { TripSnapshot } from '@/store/types';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import { importWorkbook } from '../importWorkbook';
import type { ExportSchema } from '../types';
import { _resetIdCounter } from '../validate';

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
