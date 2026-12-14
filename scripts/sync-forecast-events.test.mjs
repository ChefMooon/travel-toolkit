import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  findHeaderIndexes,
  parseCsv,
  syncCsv,
  toEvent,
} from './sync-forecast-events.mjs';

const headers = [
  'id',
  'name',
  'location key',
  'startDate',
  'endDate',
  'year',
  'description',
  'type',
];

function csvForRow(row, extraHeader = false) {
  const header = extraHeader ? ['ignored', ...headers] : headers;
  return `${header.join(',')}\n${row.join(',')}\n`;
}

describe('sync-forecast-events', () => {
  it('finds normalized header names and ignores extra columns', () => {
    const normalizedHeaders = ['ID', 'Name', 'Location Key', 'Start Date', 'end_date', 'Year', 'Description', 'TYPE'];
    const rows = parseCsv(`title\nignored\n${['extra', ...normalizedHeaders, 'other'].join(',')}\n`);
    const found = findHeaderIndexes(rows);

    expect(found.rowIndex).toBe(2);
    expect(found.indexes.get('id')).toBe(1);
    expect(found.indexes.get('type')).toBe(8);
  });

  it('uses the first duplicate required header and emits a warning', () => {
    const rows = parseCsv(`ID,ID,Name,Location Key,Start Date,endDate,Year,Description,Type\n`);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const found = findHeaderIndexes(rows);

    expect(found.indexes.get('id')).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('::warning::Duplicate required header'));
    warn.mockRestore();
  });

  it('parses quoted commas, escaped quotes, quoted newlines, and CRLF line endings', () => {
    const csv = 'id,name\r\ncomma,"Doe, Jane"\r\nquote,"A ""quoted"" name"\r\nnewline,"Line one\nLine two"\r\n';

    expect(parseCsv(csv)).toEqual([
      ['id', 'name'],
      ['comma', 'Doe, Jane'],
      ['quote', 'A "quoted" name'],
      ['newline', 'Line one\nLine two'],
    ]);
  });

  it('skips invalid dates and unknown types with GitHub Actions warnings', () => {
    const rows = parseCsv(csvForRow([
      'bad-date',
      'Bad Date',
      'tokyo',
      '02-30',
      '03-01',
      '2026',
      'Invalid date',
      'festival',
    ]));
    const found = findHeaderIndexes(rows);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(toEvent(rows[1], 2, found.indexes)).toBeNull();

    const badTypeRows = parseCsv(csvForRow([
      'bad-type',
      'Bad Type',
      'tokyo',
      '03-01',
      '03-02',
      '2026',
      'Unknown type',
      'parade',
    ]));
    const badTypeFound = findHeaderIndexes(badTypeRows);
    expect(toEvent(badTypeRows[1], 2, badTypeFound.indexes)).toBeNull();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('::warning::'));
    expect(warn.mock.calls.flat().join('\n')).toContain('invalid dates');
    expect(warn.mock.calls.flat().join('\n')).toContain('unknown type');
    warn.mockRestore();
  });

  it('skips duplicate ids within the same year', async () => {
    const csv = [
      headers.join(','),
      'duplicate,First,tokyo,03-01,03-02,2026,First event,festival',
      'duplicate,Second,tokyo,04-01,04-02,2026,Second event,festival',
    ].join('\n');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'forecast-sync-'));
    const output = path.join(tempDir, 'forecastEvents.ts');

    const events = await syncCsv(csv, output);

    expect(events).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('duplicate id'));
    warn.mockRestore();
  });

  it('leaves the output unchanged when zero valid rows remain', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'forecast-sync-'));
    const output = path.join(tempDir, 'forecastEvents.ts');
    await writeFile(output, 'unchanged\n', 'utf8');
    const csv = [
      headers.join(','),
      'bad,Bad,tokyo,02-30,03-01,2026,Bad date,festival',
    ].join('\n');

    await expect(syncCsv(csv, output)).rejects.toThrow(/No valid forecast events/);
    await expect(readFile(output, 'utf8')).resolves.toBe('unchanged\n');
  });

  it('reproduces the checked-in forecastEvents.ts byte for byte from the CSV fixture', async () => {
    const testDirectory = path.dirname(fileURLToPath(import.meta.url));
    const projectRoot = path.resolve(testDirectory, '..');
    const fixture = await readFile(path.join(projectRoot, 'scripts', 'fixtures', 'forecast-events.csv'), 'utf8');
    const current = await readFile(path.join(projectRoot, 'src', 'features', 'forecast', 'forecastEvents.ts'), 'utf8');
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'forecast-sync-'));
    const output = path.join(tempDir, 'forecastEvents.ts');

    await syncCsv(fixture, output);

    await expect(readFile(output, 'utf8')).resolves.toBe(current);
  });
});
