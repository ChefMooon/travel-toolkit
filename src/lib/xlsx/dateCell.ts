import { isValidDateOnly } from '@/lib/dateOnly';

const MAX_SERIAL = 2_958_465; // 9999-12-31
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

/**
 * Normalises a spreadsheet date cell to YYYY-MM-DD. Accepts date-only text and Excel serial
 * numbers. Returns '' for a blank cell and null when the value is present but unusable.
 */
export function parseDateCell(value: unknown): string | null {
  if (value == null) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 1 || value > MAX_SERIAL) return null;
    const date = new Date(EXCEL_EPOCH_UTC + Math.floor(value) * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    return isValidDateOnly(iso) ? iso : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return '';
    return isValidDateOnly(text) ? text : null;
  }
  return null;
}
