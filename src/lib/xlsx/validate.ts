import { isValidDateOnly } from '@/lib/dateOnly';
import { normalizeExchangeRates, normalizeTripDates, normalizeTripStructure, createTripMeta, repairTripMeta, UUID_RE, dateOrNull, isIsoTimestamp, migrateTripDocument } from '@/lib/tripDocument';
import { reportDataIssues } from '@/lib/dataIssues';
import type {
  Couple,
  NonPayingTraveller,
  CostEntry,
  ExchangeRate,
  Region,
  SplitType,
  Stop,
} from '@/store/types';
import {
  MAX_STOPS,
  MAX_STOP_LABEL_LENGTH,
  MAX_STOP_CODE_LENGTH,
  MAX_GROUPS,
  MAX_COST_ENTRIES,
  MAX_KIDS_PER_GROUP,
  MAX_TRIP_NAME_LENGTH,
  MAX_GROUP_NAME_LENGTH,
  MAX_COST_NAME_LENGTH,
  CURRENCIES,
  REGION_LIST,
  normalizeExtraCurrencies,
  TRIP_DOC_SCHEMA_VERSION,
} from '@/store/types';
import type { CostLocation } from '@/store/types';
import type { ExportableSnapshot, RawCostLink, RawImport, RawStop } from './types';
import { parseDateCell } from './dateCell';
import { parseWhere } from './costLinks';
import { GROUP_ID_HEADER, PARENT_ID_HEADER, ASSIGNMENT_IDS_HEADER } from './constants';

export class WorkbookIdentityError extends Error {
  constructor(public readonly kind: 'invalid-identity' | 'legacy-ambiguity', message: string) { super(message); this.name = 'WorkbookIdentityError'; }
}

function invalidIdentity(): never {
  throw new WorkbookIdentityError('invalid-identity', 'Invalid workbook identity data. Re-export the trip from a schema 3-capable reader.');
}


const VALID_CURRENCIES = new Set<string>(CURRENCIES);
const VALID_REGIONS = new Set<string>(REGION_LIST);
const VALID_SPLIT_TYPES = new Set<string>(['shared', 'subset', 'individual']);

export function validateImportedSnapshot(
  raw: RawImport,
  warnings: string[],
  stats?: { droppedLinkCount: number },
): ExportableSnapshot {
  const identity = prepareIdentity(raw);
  const tripId = validateTripId(raw.tripId);
  const tripName = clampString(raw.tripName ?? 'Imported Trip', MAX_TRIP_NAME_LENGTH);
  const globalMarkup = clampNumber(raw.globalMarkup, 0, 9999, 66);
  const region = validateRegion(raw.region);
  const targetCurrency = validateCurrency(raw.targetCurrency, 'USD');
  const tripStartDate = validateDate(raw.tripStartDate);
  const tripEndDate = validateDate(raw.tripEndDate);
  if ((raw.tripStartDate && !tripStartDate) || (raw.tripEndDate && !tripEndDate)) warnings.push('Invalid trip dates were omitted.');
  const dates = normalizeTripDates(tripStartDate, tripEndDate).value;
  if (tripEndDate && dates.tripEndDate === '') {
    warnings.push('Trip end date must be on or after the start date; trip dates were omitted.');
  }
  const extraCurrencies = normalizeExtraCurrencies(raw.extraCurrencies);
  const droppedExtraCurrencies = Array.isArray(raw.extraCurrencies)
    ? Array.from(new Set(raw.extraCurrencies
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim().toUpperCase())
      .filter((code) => code && !VALID_CURRENCIES.has(code))))
    : [];
  if (droppedExtraCurrencies.length > 0) {
    warnings.push(`Unsupported extra currencies were omitted: ${droppedExtraCurrencies.join(', ')}.`);
  }

  // Couples — deduplicate names
  const couples = validateCouples(raw.couples ?? [], warnings, identity);
  if (couples.length > MAX_GROUPS) {
    warnings.push(`Party truncated to ${MAX_GROUPS} groups.`);
    couples.length = MAX_GROUPS;
  }

  // Build a name→id map from validated couples
  const coupleNameToId = new Map<string, string>();
  for (const [index, c] of couples.entries()) {
    const original = String(raw.couples?.[index]?.name ?? 'Group').slice(0, MAX_GROUP_NAME_LENGTH).trim().toLowerCase() || 'group';
    coupleNameToId.set(identity ? c.id : original, c.id);
  }

  // Non-paying travellers
  const nonPayingTravellers = validateNPTs(raw.nonPayingTravellers ?? [], couples, coupleNameToId, warnings, identity);

  // Stops (before costs, so Where cells can resolve)
  const { stops, keyToId } = validateStops(raw.rawStops ?? [], warnings);

  // Costs
  const costs = validateCosts(
    raw.costs ?? [],
    coupleNameToId,
    warnings,
    raw.rawCostLinks ?? [],
    keyToId,
    stats,
    identity,
  );
  if (costs.length > MAX_COST_ENTRIES) {
    warnings.push(`Costs truncated to ${MAX_COST_ENTRIES} entries.`);
    costs.length = MAX_COST_ENTRIES;
  }

  // Exchange rates
  const exchangeRates = validateExchangeRates(raw.exchangeRates ?? []);
  const now = new Date().toISOString();
  const m = raw.rawMeta ?? {};
  let tripMeta;
  if (typeof m['Trip UUID'] === 'string' && m['Trip UUID'].length > 0) {
    if (!UUID_RE.test(m['Trip UUID'])) {
      warnings.push('Invalid trip UUID in the file was replaced with a new one.');
      tripMeta = createTripMeta(now);
    } else {
      const rawDocumentSchema = Number(m['Document Schema']);
      const documentSchema = Number.isFinite(rawDocumentSchema) && rawDocumentSchema > TRIP_DOC_SCHEMA_VERSION
        ? TRIP_DOC_SCHEMA_VERSION
        : rawDocumentSchema;
      if (Number.isFinite(rawDocumentSchema) && rawDocumentSchema > TRIP_DOC_SCHEMA_VERSION) {
        warnings.push(`Document schema ${rawDocumentSchema} is newer than supported (${TRIP_DOC_SCHEMA_VERSION}); imported best-effort.`);
      }
      tripMeta = repairTripMeta({
        uuid: m['Trip UUID'],
        createdAt: dateOrNull(m['Created At']),
        updatedAt: dateOrNull(m['Updated At']),
        revision: Number(m['Revision']),
        schemaVersion: documentSchema,
        forkedFrom: dateOrNull(m['Forked From']),
      }, now).value;
    }
  } else {
    tripMeta = createTripMeta(now);
  }

  const fetchedAt = isIsoTimestamp(m['Rates Fetched At']) ? m['Rates Fetched At'] : undefined;
  const source: ExchangeRate['source'] = m['Rates Source'] === 'frankfurter' ? 'frankfurter' : undefined;
  const asOf = isValidDateOnly(m['Rates As Of'] ?? '') ? m['Rates As Of'] : undefined;
  const exchangeRatesWithProvenance = exchangeRates.map((rate) => rate.isOverridden ? rate : {
    ...rate,
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
    ...(source === undefined ? {} : { source }),
    ...(asOf === undefined ? {} : { asOf }),
  });
  const structure = normalizeTripStructure({
    tripStartDate: dates.tripStartDate,
    tripEndDate: dates.tripEndDate,
    stops,
    extraCurrencies,
    costs,
  });
  reportDataIssues('xlsx-import', structure.issues);

  const result: ExportableSnapshot = {
    tripId,
    tripName,
    globalMarkup,
    couples,
    nonPayingTravellers,
    costs: structure.value.costs,
    stops: structure.value.stops,
    extraCurrencies: structure.value.extraCurrencies,
    exchangeRates: exchangeRatesWithProvenance,
    region,
    targetCurrency,
    tripStartDate: structure.value.tripStartDate,
    tripEndDate: structure.value.tripEndDate,
    meta: tripMeta,
  };
  const migrated = migrateTripDocument(result, { now });
  return migrated.kind === 'ok' ? migrated.doc as unknown as ExportableSnapshot : result;
}

function prepareIdentity(raw: RawImport): boolean {
  const headers = raw.identityHeaders ?? [];
  const expected = [GROUP_ID_HEADER, PARENT_ID_HEADER, ASSIGNMENT_IDS_HEADER];
  const version = raw.schemaVersion ?? 0;
  const identity = version >= 3;
  if (!identity) {
    if (headers.some((h) => expected.includes(h))) invalidIdentity();
    const counts = new Map<string, number>();
    for (const group of raw.couples ?? []) {
      const name = String(group.name ?? 'Group').slice(0, MAX_GROUP_NAME_LENGTH).trim().toLowerCase() || 'group';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const refs = [ ...(raw.nonPayingTravellers ?? []).map((n) => n.coupleId ?? ''), ...(raw.costs ?? []).flatMap((c) => c.assignedCoupleIds ?? []) ];
    if (refs.some((ref) => (counts.get(String(ref).trim().toLowerCase()) ?? 0) > 1)) {
      throw new WorkbookIdentityError('legacy-ambiguity', 'Ambiguous group names. Reopen the source trip and distinguish group names or export it from an upgraded app.');
    }
    return false;
  }
  if (raw.orphanedIdentity || expected.some((h, i) => headers[i] !== h)) invalidIdentity();
  if ((raw.couples?.length ?? 0) > MAX_GROUPS) invalidIdentity();
  const ids = new Set<string>();
  for (const group of raw.couples ?? []) {
    if (typeof group.id !== 'string' || !group.id.trim() || ids.has(group.id)) invalidIdentity();
    ids.add(group.id);
  }
  for (const traveller of raw.nonPayingTravellers ?? []) {
    if (!traveller.coupleId || !ids.has(traveller.coupleId)) invalidIdentity();
  }
  for (const [index, cost] of (raw.costs ?? []).entries()) {
    const cell = raw.rawAssignmentIds?.[index];
    let parsed: unknown;
    try { parsed = cell == null || cell === '' ? [] : JSON.parse(String(cell)); } catch { invalidIdentity(); }
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== 'string' || !id.trim() || !ids.has(id)) || new Set(parsed).size !== parsed.length) invalidIdentity();
    const split = VALID_SPLIT_TYPES.has(String(cost.splitType)) ? cost.splitType : 'shared';
    if ((split === 'shared' && parsed.length !== 0) || (split === 'individual' && parsed.length !== 1) || (split === 'subset' && parsed.length < 1)) invalidIdentity();
    cost.assignedCoupleIds = parsed as string[];
  }
  return true;
}

function validateDate(raw: unknown): string {
  return typeof raw === 'string' && isValidDateOnly(raw) ? raw : '';
}

function validateTripId(raw: unknown): string {
  const str = String(raw ?? '').replace(/\D/g, '').slice(0, 6);
  if (str.length === 6) return str;
  // Generate a random 6-digit ID
  return String(Math.floor(100000 + Math.random() * 900000));
}

function validateRegion(raw: unknown): Region {
  const str = String(raw ?? '');
  if (VALID_REGIONS.has(str)) return str as Region;
  return 'Europe';
}

function validateCurrency(raw: unknown, fallback: string): string {
  const str = String(raw ?? '').toUpperCase();
  if (VALID_CURRENCIES.has(str as (typeof CURRENCIES)[number])) return str;
  return fallback;
}

function clampString(raw: string, maxLen: number): string {
  return raw.slice(0, maxLen);
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

let _idCounter = 0;
function nextId(): string {
  _idCounter += 1;
  return `imp-${Date.now()}-${_idCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Reset counter (for tests). */
export function _resetIdCounter(): void {
  _idCounter = 0;
}

function validateCouples(
  raw: Partial<Couple>[],
  warnings: string[],
  identity: boolean,
): Couple[] {
  const seen = new Map<string, number>(); // lowercased name → count
  const result: Couple[] = [];

  for (const c of raw) {
    let name = clampString(String(c.name ?? 'Group'), MAX_GROUP_NAME_LENGTH).trim();
    if (!name) name = 'Group';

    const lower = name.toLowerCase();
    const count = seen.get(lower) ?? 0;
    if (!identity && count > 0) {
      const deduped = `${name} ${count + 1}`;
      warnings.push(`Duplicate group name "${name}" renamed to "${deduped}".`);
      name = deduped;
    }
    seen.set(lower, count + 1);

    result.push({
      id: identity ? c.id! : nextId(),
      name,
      colorIndex: clampNumber(c.colorIndex, 1, 10, ((result.length % 10) + 1)),
      iconIndex: clampNumber(c.iconIndex, 1, 10, ((result.length % 10) + 1)),
      sortOrder: result.length,
    });
  }

  return result;
}

function validateNPTs(
  raw: Partial<NonPayingTraveller>[],
  couples: Couple[],
  nameToId: Map<string, string>,
  warnings: string[],
  identity: boolean,
): NonPayingTraveller[] {
  // Count per couple for limit enforcement
  const countPerCouple = new Map<string, number>();
  const result: NonPayingTraveller[] = [];

  for (const npt of raw) {
    const label = clampString(String(npt.label ?? 'Child'), 50).trim() || 'Child';

    // coupleId might be an actual id or a couple name (from xlsx)
    let coupleId = String(npt.coupleId ?? '');

    // Try name lookup first
    const byName = nameToId.get(identity ? coupleId : coupleId.trim().toLowerCase());
    if (byName) {
      coupleId = byName;
    } else if (!couples.some((c) => c.id === coupleId)) {
      // Unresolved parent
      if (couples.length > 0) {
        warnings.push(`Non-paying traveller "${label}" has unknown parent "${coupleId}", assigned to first group.`);
        coupleId = couples[0]!.id;
      } else {
        continue; // skip — no couples to assign to
      }
    }

    const current = countPerCouple.get(coupleId) ?? 0;
    if (current >= MAX_KIDS_PER_GROUP) {
      warnings.push(`Group limit reached: "${label}" skipped.`);
      continue;
    }
    countPerCouple.set(coupleId, current + 1);

    result.push({ id: nextId(), label, coupleId });
  }

  return result;
}

function validateStops(
  raw: RawStop[],
  warnings: string[],
): { stops: Stop[]; keyToId: Map<string, string> } {
  const stops: Stop[] = [];
  const keyToId = new Map<string, string>();

  for (const r of raw) {
    if (stops.length >= MAX_STOPS) {
      warnings.push(`Stops truncated to ${MAX_STOPS}.`);
      break;
    }
    const label = String(r.label ?? '').trim().slice(0, MAX_STOP_LABEL_LENGTH).trim();
    if (!label) continue;
    const stop: Stop = { id: nextId(), label };
    const code = String(r.code ?? '').trim().slice(0, MAX_STOP_CODE_LENGTH);
    if (code) stop.code = code;
    const arrive = parseDateCell(r.arrive);
    const depart = parseDateCell(r.depart);
    if (arrive) stop.arriveDate = arrive;
    if (depart) stop.departDate = depart;
    if (arrive === null || depart === null) warnings.push(`Stop "${label}": invalid date omitted.`);

    if (keyToId.has(r.key)) {
      warnings.push(`Duplicate stop number "${r.key}"; links use the first one.`);
    } else {
      keyToId.set(r.key, stop.id);
    }
    stops.push(stop);
  }

  return { stops, keyToId };
}

/** Resolves a raw `Where` cell; null means it could not be resolved (counted and warned by caller). */
function resolveWhere(rawWhere: unknown, keyToId: Map<string, string>): CostLocation | null | undefined {
  const parsed = parseWhere(rawWhere);
  if (parsed.kind === 'blank') return undefined;
  if (parsed.kind === 'trip') return { kind: 'trip' };
  if (parsed.kind === 'stop') {
    const stopId = keyToId.get(parsed.key);
    return stopId ? { kind: 'stop', stopId } : null;
  }
  if (parsed.kind === 'leg') {
    const fromStopId = keyToId.get(parsed.fromKey);
    const toStopId = keyToId.get(parsed.toKey);
    return fromStopId && toStopId && fromStopId !== toStopId ? { kind: 'leg', fromStopId, toStopId } : null;
  }
  return null;
}

function validateCosts(
  raw: Partial<CostEntry>[],
  nameToId: Map<string, string>,
  warnings: string[],
  rawLinks: RawCostLink[] = [],
  keyToId: Map<string, string> = new Map(),
  stats?: { droppedLinkCount: number },
  identity = false,
): CostEntry[] {
  const result: CostEntry[] = [];

  for (const [index, c] of raw.entries()) {
    const name = clampString(String(c.name ?? 'Cost'), MAX_COST_NAME_LENGTH).trim() || 'Cost';
    const currency = validateCurrency(c.currency, 'USD');
    const value = clampNumber(c.value, 0, 999_999_999, 0);
    const markupRaw = c.markupOverride;
    const markupOverride = markupRaw == null ? null : clampNumber(markupRaw, 0, 9999, null as unknown as number);
    const splitType: SplitType = VALID_SPLIT_TYPES.has(String(c.splitType)) ? (c.splitType as SplitType) : 'shared';
    const type = c.type ?? null;

    // Resolve assigned couple IDs — may be names from xlsx
    const rawIds = c.assignedCoupleIds ?? [];
    const assignedCoupleIds: string[] = [];
    for (const raw of rawIds) {
      const byName = nameToId.get(identity ? String(raw) : String(raw).trim().toLowerCase());
      if (byName) {
        assignedCoupleIds.push(byName);
      } else {
        warnings.push(`Cost "${name}": unresolved assignment "${raw}".`);
      }
    }

    const entry: CostEntry = {
      id: nextId(),
      name,
      currency,
      value,
      markupOverride: typeof markupOverride === 'number' && !Number.isNaN(markupOverride) ? markupOverride : null,
      splitType,
      assignedCoupleIds,
      sortOrder: result.length,
      type,
    };

    const link = rawLinks[index];
    if (link) {
      const location = resolveWhere(link.where, keyToId);
      if (location) {
        entry.location = location;
      } else if (location === null) {
        warnings.push(`Cost "${name}": unresolved location "${String(link.where).trim()}" left unassigned.`);
        if (stats) stats.droppedLinkCount += 1;
      }
      const date = parseDateCell(link.dateCell);
      if (date) entry.date = date;
      else if (date === null) warnings.push(`Cost "${name}": invalid date omitted.`);
    }

    result.push(entry);
  }

  return result;
}

function validateExchangeRates(raw: Partial<ExchangeRate>[]): ExchangeRate[] {
  const candidates: ExchangeRate[] = [];
  const seen = new Set<string>();

  for (const r of raw) {
    const currency = String(r.currency ?? '').toUpperCase();
    if (!currency || seen.has(currency)) continue;
    seen.add(currency);

    candidates.push({
      currency,
      rateToUSD: Number(r.rateToUSD),
      isOverridden: r.isOverridden === true,
    });
  }

  return normalizeExchangeRates(candidates).value;
}
