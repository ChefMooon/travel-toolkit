import { formatDateOnly } from '@/i18n/format';

/** "6 Nov 2026" for a YYYY-MM-DD string; empty for anything else. */
export function formatSheetDate(value: string | null | undefined): string {
  return formatDateOnly(value, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
  const from = formatSheetDate(start);
  const to = formatSheetDate(end);
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to;
}
