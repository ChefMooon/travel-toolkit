import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORECAST_TYPES = new Set(['festival', 'holiday', 'conference', 'sporting', 'other']);
const REQUIRED_HEADERS = [
  'id',
  'name',
  'location key',
  'startDate',
  'endDate',
  'year',
  'description',
  'type',
];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outputPath = path.join(projectRoot, 'src', 'features', 'forecast', 'forecastEvents.ts');

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        value += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }

    if (char === ',') {
      row.push(value);
      value = '';
      continue;
    }

    if (char === '\n') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
      continue;
    }

    if (char === '\r') {
      continue;
    }

    value += char;
  }

  if (value.length > 0 || row.length > 0) {
    row.push(value);
    rows.push(row);
  }

  return rows;
}

export function quote(value) {
  return JSON.stringify(value);
}

export function normalizeHeaderName(value) {
  return value.toLowerCase().replace(/[\s_-]/g, '');
}

export function findHeaderIndexes(rows) {
  const canonicalHeaders = new Map(
    REQUIRED_HEADERS.map((header) => [normalizeHeaderName(header), header]),
  );

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex] ?? [];
    const indexes = new Map();

    for (let columnIndex = 0; columnIndex < row.length; columnIndex += 1) {
      const header = row[columnIndex]?.trim() ?? '';
      const canonicalHeader = canonicalHeaders.get(normalizeHeaderName(header));
      if (canonicalHeader) {
        if (indexes.has(canonicalHeader)) {
          console.warn(`::warning::Duplicate required header "${header}" in row ${rowIndex + 1}; using the first occurrence.`);
          continue;
        }
        indexes.set(canonicalHeader, columnIndex);
      }
    }

    if (REQUIRED_HEADERS.every((header) => indexes.has(header))) {
      return { rowIndex, indexes };
    }
  }

  throw new Error(`Missing required header row. Required headers: ${REQUIRED_HEADERS.join(', ')}`);
}

function isValidDate(value) {
  if (!/^\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [month, day] = value.split('-').map(Number);
  if (!month || month > 12 || !day) {
    return false;
  }

  const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

export function toEvent(row, rowNumber, indexes) {
  const get = (header) => (row[indexes.get(header) ?? -1] ?? '').trim();
  const idRaw = get('id');
  const nameRaw = get('name');
  const locationKeyRaw = get('location key');
  const startDateRaw = get('startDate');
  const endDateRaw = get('endDate');
  const yearRaw = get('year');
  const descriptionRaw = get('description');
  const typeRaw = get('type');

  const id = idRaw.trim();
  const name = nameRaw.trim();
  const locationKey = locationKeyRaw.trim().toLowerCase();
  const startDate = startDateRaw.trim();
  const endDate = endDateRaw.trim();
  const yearStr = yearRaw.trim();
  const description = descriptionRaw.trim();
  const type = typeRaw.trim().toLowerCase();

  if (!id) {
    console.warn(`::warning::Skipping row ${rowNumber}: id is blank.`);
    return null;
  }

  if (!name || !locationKey || !startDate || !endDate || !yearStr || !description || !type) {
    console.warn(`::warning::Skipping row ${rowNumber}: one or more required columns are blank.`);
    return null;
  }

  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    console.warn(`::warning::Skipping row ${rowNumber}: invalid dates "${startDate}" / "${endDate}"; dates must use a valid MM-DD format.`);
    return null;
  }

  if (!/^\d{4}$/.test(yearStr)) {
    console.warn(`::warning::Skipping row ${rowNumber}: year must be a 4-digit number.`);
    return null;
  }

  const year = Number(yearStr);

  if (!FORECAST_TYPES.has(type)) {
    console.warn(`::warning::Skipping row ${rowNumber}: unknown type "${typeRaw.trim()}".`);
    return null;
  }

  return {
    id,
    name,
    locationKey,
    startDate,
    endDate,
    year,
    description,
    type,
  };
}

export function renderEvent(event) {
  return [
    '  {',
    `    id: ${quote(event.id)},`,
    `    name: ${quote(event.name)},`,
    `    locationKey: ${quote(event.locationKey)},`,
    `    startDate: ${quote(event.startDate)},`,
    `    endDate: ${quote(event.endDate)},`,
    `    year: ${event.year},`,
    `    description: ${quote(event.description)},`,
    `    type: ${quote(event.type)},`,
    '  },',
  ].join('\n');
}

export function renderOutput(events) {
  const renderedEvents = events.length > 0
    ? events.map((event) => renderEvent(event)).join('\n')
    : '';

  return `import type { ForecastEvent } from './forecastTypes';

export const FORECAST_EVENTS: ForecastEvent[] = [
${renderedEvents}
];

export function getEventsForRange(locationName: string, dateFrom: string, dateTo: string): ForecastEvent[] {
  const locationKey = locationName.toLowerCase().trim();
  const toMD = (date: string) => date.slice(5);
  const toYear = (date: string) => Number(date.slice(0, 4));
  const rangeStart = toMD(dateFrom);
  const rangeEnd = toMD(dateTo);
  const yearStart = toYear(dateFrom);
  const yearEnd = toYear(dateTo);

  const overlaps = (start: string, end: string) => start <= rangeEnd && end >= rangeStart;

  const locationEvents = FORECAST_EVENTS.filter((e) => e.locationKey === locationKey);

  const grouped = new Map<string, ForecastEvent[]>();
  for (const event of locationEvents) {
    const list = grouped.get(event.id) ?? [];
    list.push(event);
    grouped.set(event.id, list);
  }

  const results: ForecastEvent[] = [];

  for (const [, entries] of grouped) {
    const yearMatch = entries.find(
      (e) => e.year >= yearStart && e.year <= yearEnd && overlaps(e.startDate, e.endDate),
    );

    if (yearMatch) {
      results.push(yearMatch);
      continue;
    }

    const firstEntry = entries[0];
    if (!firstEntry) {
      continue;
    }

    let minStart = firstEntry.startDate;
    let maxEnd = firstEntry.endDate;
    let latest: ForecastEvent = firstEntry;
    for (const e of entries) {
      if (e.startDate < minStart) minStart = e.startDate;
      if (e.endDate > maxEnd) maxEnd = e.endDate;
      if (e.year > latest.year) latest = e;
    }

    if (overlaps(minStart, maxEnd)) {
      results.push({ ...latest, startDate: minStart, endDate: maxEnd, year: 0 });
    }
  }

  return results;
}
`;
}

export async function syncCsv(csvText, targetPath = outputPath) {
  const rows = parseCsv(csvText);
  const { rowIndex, indexes } = findHeaderIndexes(rows);
  const events = [];
  const seenIdsByYear = new Set();

  for (let index = rowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    if (row.every((cell) => cell.trim() === '')) {
      continue;
    }

    const event = toEvent(row, index + 1, indexes);
    if (!event) {
      continue;
    }

    const duplicateKey = `${event.id}\0${event.year}`;
    if (seenIdsByYear.has(duplicateKey)) {
      console.warn(`::warning::Skipping row ${index + 1}: duplicate id "${event.id}" within year ${event.year}.`);
      continue;
    }

    seenIdsByYear.add(duplicateKey);
    events.push(event);
  }

  if (events.length === 0) {
    throw new Error('No valid forecast events remain after skipping bad rows.');
  }

  await writeFile(targetPath, renderOutput(events), 'utf8');
  return events;
}

export async function main() {
  const sheetUrl = process.env.FORECAST_SHEET_URL?.trim();

  if (!sheetUrl) {
    throw new Error('Missing FORECAST_SHEET_URL. Add it to .env for local runs or Actions secret for CI.');
  }

  const response = await fetch(sheetUrl);

  if (!response.ok) {
    throw new Error(`Failed to fetch CSV (${response.status} ${response.statusText}).`);
  }

  const csvText = await response.text();
  const events = await syncCsv(csvText);

  console.log(`Synced ${events.length} forecast events to src/features/forecast/forecastEvents.ts`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((error) => {
    console.error('Failed to sync forecast events:', error);
    process.exitCode = 1;
  });
}
