import type { RateRefresh } from './types';

export function rateRefresh(rates: Record<string, number>): RateRefresh {
  return { rates, fetchedAt: '2026-11-11T09:00:00.000Z', updatedAt: '2026-11-10' };
}

export function seedPersisted(key: string, state: unknown, version: number): void {
  localStorage.setItem(key, JSON.stringify({ state, version }));
}

export function readPersisted(key: string): { state: Record<string, unknown>; version: number } | null {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  return JSON.parse(raw) as { state: Record<string, unknown>; version: number };
}
