import { isRecord } from '@/lib/isRecord';
import type { Normalized } from './issues';
import { pickTripContent, type TripContent } from './fields';
import { normalizeTripStructure } from './structure';
import { validateTripFields } from './validateFields';

export * from './dates';
export * from './fields';
export * from './identity';
export * from './issues';
export * from './meta';
export * from './migrate';
export * from './structure';
export * from './validateFields';

export function normalizeTripDocument(raw: unknown, fallback: TripContent): Normalized<TripContent & { meta?: unknown }> {
  if (!isRecord(raw)) return { value: pickTripContent(fallback), issues: [{ code: 'document-invalid', path: '', action: 'defaulted' }] };
  const fields = validateTripFields(raw, fallback);
  const structure = normalizeTripStructure(fields.value, fallback.costs);
  const value = { ...fields.value, ...structure.value } as TripContent & { meta?: unknown };
  return { value, issues: [...fields.issues, ...structure.issues] };
}
