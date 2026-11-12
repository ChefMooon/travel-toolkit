import { isValidDateOnly } from '@/lib/dateOnly';
import type { DataIssue, Normalized } from './issues';

export function normalizeTripDates(start: unknown, end: unknown): Normalized<{ tripStartDate: string; tripEndDate: string }> {
  const tripStartDate = typeof start === 'string' && isValidDateOnly(start) ? start : '';
  let tripEndDate = typeof end === 'string' && isValidDateOnly(end) ? end : '';
  let normalizedStartDate = tripStartDate;
  if (tripEndDate && (!normalizedStartDate || tripEndDate < normalizedStartDate)) {
    normalizedStartDate = '';
    tripEndDate = '';
  }

  const value = { tripStartDate: normalizedStartDate, tripEndDate };
  const issues: DataIssue[] = [];
  if (start !== undefined && start !== value.tripStartDate) {
    issues.push({ code: 'trip-dates-invalid', path: 'tripStartDate', action: 'repaired' });
  }
  if (end !== undefined && end !== value.tripEndDate) {
    issues.push({ code: 'trip-dates-invalid', path: 'tripEndDate', action: 'repaired' });
  }
  return { value, issues };
}

export function dateOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function dateFromNull(value: string | null | undefined): string {
  return value ?? '';
}

export function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}
