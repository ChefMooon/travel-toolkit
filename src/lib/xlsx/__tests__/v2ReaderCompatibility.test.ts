import { expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildSingleSheet } from '../singleSheetBuilder';
import { buildThreeSheet } from '../threeSheetBuilder';
import type { ExportableSnapshot } from '../types';

// Emulates the v1.6.1 reader's name-based lookup after it accepts a newer schema.
it.each(['single', 'three'] as const)('v2 reader best-effort import can misassign duplicate names in %s layout', (layout) => {
  const source: ExportableSnapshot = {
    tripId: '123456', tripName: 'Compatibility', globalMarkup: 0, region: 'Europe', targetCurrency: 'USD',
    couples: [{ id: 'a', name: 'Same', colorIndex: 1, iconIndex: 1, sortOrder: 0 }, { id: 'b', name: 'Same', colorIndex: 2, iconIndex: 2, sortOrder: 1 }],
    nonPayingTravellers: [{ id: 'n', label: 'Child', coupleId: 'b' }],
    costs: [{ id: 'x', name: 'Second', currency: 'USD', value: 10, markupOverride: null, splitType: 'individual', assignedCoupleIds: ['b'], sortOrder: 0 }],
    exchangeRates: [],
  };
  const wb = layout === 'single' ? buildSingleSheet(source, XLSX) : buildThreeSheet(source, XLSX);
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const read = XLSX.read(bytes, { type: 'array' });
  const party = read.Sheets[layout === 'single' ? 'Trip' : 'Party']!;
  const costs = read.Sheets[layout === 'single' ? 'Trip' : 'Costs']!;
  const marker = read.Sheets[layout === 'single' ? 'Trip' : 'Summary']![layout === 'single' ? 'B2' : 'B1']!.v;
  const groupNames = layout === 'single' ? [party.D3.v, party.D4.v] : [party.A3.v, party.A4.v];
  const childName = party[layout === 'single' ? 'J3' : 'B8']!.v;
  const costName = costs[layout === 'single' ? 'Q3' : 'F2']!.v;
  expect(marker).toBe(3); // A v2 reader warns and continues for a newer schema.
  expect(groupNames.findIndex((name) => name === childName)).toBe(0);
  expect(groupNames.findIndex((name) => name === costName)).toBe(0);
  expect(source.nonPayingTravellers[0]!.coupleId).toBe('b');
  expect(source.costs[0]!.assignedCoupleIds).toEqual(['b']);
});
