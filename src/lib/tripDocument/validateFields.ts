import { REGION_LIST } from '@/store/types';
import { generateTripId } from '@/store/tripId';
import type { ExchangeRate, Region } from '@/store/types';
import { isRecord } from '@/lib/isRecord';
import type { DataIssue, Normalized } from './issues';
import type { TripContent } from './fields';
import { isIsoTimestamp } from './dates';
import { isValidDateOnly } from '@/lib/dateOnly';

export type ValidatedTripFields = Omit<TripContent, 'stops' | 'extraCurrencies' | 'tripStartDate' | 'tripEndDate'> & {
  stops?: unknown; extraCurrencies?: unknown; tripStartDate?: unknown; tripEndDate?: unknown; meta?: unknown;
};

const CONTENT_FIELDS = ['tripId', 'tripName', 'globalMarkup', 'couples', 'nonPayingTravellers', 'costs', 'exchangeRates', 'region', 'targetCurrency'] as const;
const STRUCTURE_FIELDS = ['stops', 'extraCurrencies', 'tripStartDate', 'tripEndDate'] as const;
const SPLIT_TYPES = new Set(['shared', 'subset', 'individual']);
const validIndex = (v: unknown) => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 10;

export function normalizeExchangeRates(raw: unknown): Normalized<ExchangeRate[]> {
  const issues: DataIssue[] = [];
  if (!Array.isArray(raw)) return { value: [], issues: [{ code: 'field-invalid', path: 'exchangeRates', action: 'defaulted' }] };
  const result: ExchangeRate[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    if (!isRecord(item) || typeof item.currency !== 'string' || !item.currency || typeof item.rateToUSD !== 'number' || !Number.isFinite(item.rateToUSD) || item.rateToUSD <= 0) {
      issues.push({ code: 'entry-dropped', path: `exchangeRates[${i}]`, action: 'dropped' }); return;
    }
    if (seen.has(item.currency)) { issues.push({ code: 'entry-dropped', path: `exchangeRates[${i}]`, action: 'dropped' }); return; }
    seen.add(item.currency);
    const entry = { ...item } as unknown as ExchangeRate;
    if ('isOverridden' in item && typeof item.isOverridden !== 'boolean') {
      entry.isOverridden = item.isOverridden === true;
      issues.push({ code: 'entry-repaired', path: `exchangeRates[${i}]`, action: 'repaired' });
    }
    if ('fetchedAt' in item && entry.fetchedAt !== null) entry.fetchedAt = isIsoTimestamp(item.fetchedAt) ? item.fetchedAt : null;
    if ('asOf' in item && entry.asOf !== null) entry.asOf = typeof item.asOf === 'string' && isValidDateOnly(item.asOf) ? item.asOf : null;
    if ('source' in item && entry.source !== null) entry.source = item.source === 'frankfurter' ? item.source : null;
    result.push(entry);
  });
  return { value: result, issues };
}

export function validateTripFields(raw: Record<string, unknown>, fallback: TripContent): Normalized<ValidatedTripFields> {
  const issues: DataIssue[] = [];
  const result: Record<string, unknown> = {};
  const mark = (code: string, path: string, action: DataIssue['action'] = 'repaired') => issues.push({ code, path, action });
  const fb = (key: typeof CONTENT_FIELDS[number]) => fallback[key];
  const fallbackValue = (key: typeof CONTENT_FIELDS[number]): unknown => fb(key);
  const normalizeField = (key: typeof CONTENT_FIELDS[number], value: unknown): unknown => {
    if (key === 'tripId') {
      if (typeof value === 'string') return value;
      mark('field-invalid', key, 'defaulted'); return typeof value === 'number' ? String(value) : generateTripId();
    }
    if (key === 'tripName') { if (typeof value === 'string') return value; mark('field-invalid', key, 'defaulted'); return ''; }
    if (key === 'globalMarkup') { if (typeof value === 'number' && Number.isFinite(value)) return value; mark('field-invalid', key, 'defaulted'); return fallback.globalMarkup; }
    if (key === 'region') { if (typeof value === 'string' && REGION_LIST.includes(value as Region)) return value; mark('field-invalid', key, 'defaulted'); return fallback.region; }
    if (key === 'targetCurrency') { if (typeof value === 'string' && value) return value; mark('field-invalid', key, 'defaulted'); return fallback.targetCurrency; }
    if (!Array.isArray(value)) { mark('field-invalid', key, 'defaulted'); return fallbackValue(key); }
    if (key === 'exchangeRates') {
      const normalized = normalizeExchangeRates(value); issues.push(...normalized.issues); return normalized.value;
    }
    const output: unknown[] = [];
    value.forEach((entry, i) => {
      const path = `${key}[${i}]`;
      if (!isRecord(entry) || typeof entry.id !== 'string') { mark('entry-dropped', path, 'dropped'); return; }
      const copy: Record<string, unknown> = { ...entry };
      let repaired = false;
      const fix = (field: string, v: unknown) => { if (copy[field] !== v) { copy[field] = v; repaired = true; } };
      if (key === 'couples') {
        if (typeof entry.name !== 'string') fix('name', '');
        if (!validIndex(entry.colorIndex)) fix('colorIndex', 1);
        if (!validIndex(entry.iconIndex)) fix('iconIndex', 1);
        if (typeof entry.sortOrder !== 'number' || !Number.isFinite(entry.sortOrder)) fix('sortOrder', i);
      } else if (key === 'nonPayingTravellers') {
        if (typeof entry.label !== 'string') fix('label', '');
        if (typeof entry.coupleId !== 'string') fix('coupleId', '');
      } else {
        const currency = typeof entry.currency === 'string' && entry.currency ? entry.currency : fallback.targetCurrency;
        if (entry.name !== undefined && typeof entry.name !== 'string') fix('name', '');
        else if (!('name' in entry)) fix('name', '');
        if (entry.currency !== currency) fix('currency', currency);
        let amount = entry.value;
        if (typeof amount === 'string' && amount.trim() !== '' && Number.isFinite(Number(amount))) amount = Number(amount);
        if (typeof amount !== 'number' || !Number.isFinite(amount)) amount = 0;
        fix('value', amount);
        if (typeof entry.markupOverride !== 'number' || !Number.isFinite(entry.markupOverride)) fix('markupOverride', null);
        if (typeof entry.splitType !== 'string' || !SPLIT_TYPES.has(entry.splitType)) fix('splitType', 'shared');
        const assigned = Array.isArray(entry.assignedCoupleIds) ? entry.assignedCoupleIds.filter((id): id is string => typeof id === 'string') : [];
        if (JSON.stringify(assigned) !== JSON.stringify(entry.assignedCoupleIds)) fix('assignedCoupleIds', assigned);
        if (typeof entry.sortOrder !== 'number' || !Number.isFinite(entry.sortOrder)) fix('sortOrder', i);
        if ('type' in entry && entry.type !== null && typeof entry.type !== 'string') { delete copy.type; repaired = true; }
      }
      if (repaired) mark('entry-repaired', path);
      output.push(copy);
    });
    return output;
  };
  for (const key of Object.keys(raw)) {
    if ((CONTENT_FIELDS as readonly string[]).includes(key)) result[key] = normalizeField(key as typeof CONTENT_FIELDS[number], raw[key]);
    else if ((STRUCTURE_FIELDS as readonly string[]).includes(key)) result[key] = raw[key];
    else if (key === 'meta') result.meta = raw.meta;
  }
  for (const key of CONTENT_FIELDS) if (!(key in result)) result[key] = fallback[key];
  return { value: result as ValidatedTripFields, issues };
}

export function hasRequiredTripShape(raw: unknown): boolean {
  return isRecord(raw) && typeof raw.tripId === 'string' && typeof raw.tripName === 'string'
    && typeof raw.targetCurrency === 'string' && typeof raw.region === 'string'
    && Array.isArray(raw.couples) && Array.isArray(raw.nonPayingTravellers) && Array.isArray(raw.costs)
    && Array.isArray(raw.exchangeRates) && typeof raw.globalMarkup === 'number';
}
