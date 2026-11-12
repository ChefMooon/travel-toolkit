import { describe, expect, it } from 'vitest';
import { dateFromNull, dateOrNull, isIsoTimestamp, normalizeTripDates } from './dates';

describe('normalizeTripDates', () => {
  it('keeps valid dates', () => {
    expect(normalizeTripDates('2026-01-01', '2026-01-02')).toEqual({
      value: { tripStartDate: '2026-01-01', tripEndDate: '2026-01-02' }, issues: [],
    });
  });

  it('clears an end date before the start', () => {
    expect(normalizeTripDates('2026-01-02', '2026-01-01')).toEqual({
      value: { tripStartDate: '', tripEndDate: '' },
      issues: [
        { code: 'trip-dates-invalid', path: 'tripStartDate', action: 'repaired' },
        { code: 'trip-dates-invalid', path: 'tripEndDate', action: 'repaired' },
      ],
    });
  });

  it('clears an end date without a start', () => {
    expect(normalizeTripDates('', '2026-01-01')).toEqual({
      value: { tripStartDate: '', tripEndDate: '' },
      issues: [{ code: 'trip-dates-invalid', path: 'tripEndDate', action: 'repaired' }],
    });
  });

  it('drops invalid calendar dates and reports them', () => {
    expect(normalizeTripDates('2026-02-30', 'nope')).toEqual({
      value: { tripStartDate: '', tripEndDate: '' },
      issues: [
        { code: 'trip-dates-invalid', path: 'tripStartDate', action: 'repaired' },
        { code: 'trip-dates-invalid', path: 'tripEndDate', action: 'repaired' },
      ],
    });
  });

  it('dateOrNull and dateFromNull round trip', () => {
    expect(dateOrNull('2026-01-01')).toBe('2026-01-01');
    expect(dateFromNull(dateOrNull('2026-01-01'))).toBe('2026-01-01');
    expect(dateOrNull('')).toBeNull();
    expect(dateFromNull(null)).toBe('');
    expect(dateFromNull(undefined)).toBe('');
  });

  it('isIsoTimestamp accepts ISO timestamps and rejects date-only and garbage', () => {
    expect(isIsoTimestamp('2026-01-01T10:20:30.123Z')).toBe(true);
    expect(isIsoTimestamp('2026-01-01T10:20:30+05:00')).toBe(true);
    expect(isIsoTimestamp('2026-01-01')).toBe(false);
    expect(isIsoTimestamp('garbage')).toBe(false);
  });
});
