import { backupKey } from './keys';
import { rawGet, rawSet } from './rawStorage';

export function backupOnce(key: string, raw: string, now = new Date().toISOString()): boolean {
  const target = backupKey(key);
  const existing = rawGet(target);
  if (!existing.ok) return false;
  if (existing.value !== null) return true;
  return rawSet(target, JSON.stringify({ backedUpAt: now, raw }));
}
