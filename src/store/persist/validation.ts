import type { DataIssue, Normalized } from '@/lib/tripDocument/issues';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readRecord(persisted: unknown): Normalized<Record<string, unknown>> {
  if (isRecord(persisted)) return { value: persisted, issues: [] };
  if (persisted === undefined || persisted === null) return { value: {}, issues: [] };
  return { value: {}, issues: [{ code: 'state-invalid', path: '', action: 'defaulted' }] };
}

export function pickField<T>(record: Record<string, unknown>, key: string, guard: (v: unknown) => v is T, fallback: T, issues: DataIssue[]): T {
  if (!(key in record)) return fallback;
  const value = record[key];
  if (guard(value)) return value;
  issues.push({ code: 'field-invalid', path: key, action: 'defaulted' });
  return fallback;
}
