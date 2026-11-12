import { quarantineKey } from './keys';
import { rawGet, rawSet } from './rawStorage';

interface QuarantineEntry {
  at: string;
  reason: string;
  raw: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function quarantine(key: string, reason: string, raw: unknown, now = new Date().toISOString()): boolean {
  const target = quarantineKey(key);
  const existing = rawGet(target);
  if (!existing.ok) return false;

  let entries: QuarantineEntry[] = [];
  if (existing.value !== null) {
    try {
      const parsed: unknown = JSON.parse(existing.value);
      if (!isRecord(parsed) || !Array.isArray(parsed.entries)) return false;
      entries = parsed.entries as QuarantineEntry[];
    } catch {
      return false;
    }
  }

  const serializedRaw = JSON.stringify(raw);
  if (entries.some((entry) => JSON.stringify(entry.raw) === serializedRaw)) return true;

  entries.push({ at: now, reason, raw });
  return rawSet(target, JSON.stringify({ entries }));
}
