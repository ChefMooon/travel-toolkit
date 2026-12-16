import type { RateRefresh } from './types';
import { resetCoordinatedStoreSession } from './persist/createPersistedStore';

export function rateRefresh(rates: Record<string, number>): RateRefresh {
  return { rates, fetchedAt: '2026-11-11T09:00:00.000Z', updatedAt: '2026-11-10' };
}

export function seedPersisted(key: string, state: unknown, version: number): void {
  const id = key === 'travel-toolkit-trip-data' ? 'trip' : key === 'travel-toolkit-save-slots' ? 'saveSlots' : null;
  if (id) resetCoordinatedStoreSession(id);
  localStorage.setItem(key, JSON.stringify({ state, version }));
}

export function readPersisted(key: string): { state: Record<string, unknown>; version: number } | null {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  return JSON.parse(raw) as { state: Record<string, unknown>; version: number };
}
