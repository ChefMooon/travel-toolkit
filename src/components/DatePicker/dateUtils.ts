import { isValidDateOnly } from '@/lib/dateOnly';

export { isValidDateOnly };

export function getDateDraftError(start: string, end: string): string {
  if (start && !isValidDateOnly(start)) return 'Enter a valid trip start date in YYYY-MM-DD format.';
  if (end && !isValidDateOnly(end)) return 'Enter a valid trip end date in YYYY-MM-DD format.';
  if (end && !start) return 'Choose a trip start date before the end date.';
  if (start && end && end < start) return 'End date must be on or after the start date.';
  return '';
}
