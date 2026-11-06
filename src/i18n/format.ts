import i18n from '@/i18n';
import { isValidDateOnly } from '@/lib/dateOnly';

export function activeLocale(): string {
  return i18n.resolvedLanguage && i18n.resolvedLanguage !== 'en' ? i18n.resolvedLanguage : 'en-US';
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(activeLocale(), options).format(value);
}

export function formatCurrency(value: number, currency: string, options: Omit<Intl.NumberFormatOptions, 'style' | 'currency'> = {}): string {
  return new Intl.NumberFormat(activeLocale(), { style: 'currency', currency, ...options }).format(value);
}

export function formatDate(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(activeLocale(), options).format(value);
}

/** Formats a YYYY-MM-DD string in UTC (so the calendar day never shifts); empty for anything invalid. */
export function formatDateOnly(value: string | null | undefined, options: Intl.DateTimeFormatOptions): string {
  if (!value || !isValidDateOnly(value)) return '';
  return formatDate(new Date(`${value}T00:00:00Z`), { ...options, timeZone: 'UTC' });
}

export function formatRelativeTime(value: number, unit: Intl.RelativeTimeFormatUnit, options?: Intl.RelativeTimeFormatOptions): string {
  return new Intl.RelativeTimeFormat(activeLocale(), options).format(value, unit);
}
