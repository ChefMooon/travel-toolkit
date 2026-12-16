type Listener = () => void;
const listeners = new Set<Listener>();
const pending = new Map<string, number>();
const failed = new Set<string>();
let snapshot = '0:0';

function publish() {
  snapshot = `${[...pending.values()].reduce((total, count) => total + count, 0)}:${failed.size}`;
  listeners.forEach((listener) => listener());
}

export function beginPersistWrite(id: string): void {
  pending.set(id, (pending.get(id) ?? 0) + 1);
  publish();
}

export function finishPersistWrite(id: string, ok: boolean): void {
  const count = pending.get(id) ?? 0;
  if (count <= 1) pending.delete(id); else pending.set(id, count - 1);
  if (ok) failed.delete(id); else failed.add(id);
  publish();
}

export function recordPersistFailure(id: string): void {
  failed.add(id);
  publish();
}

export function finishPersistHydration(id: string, ok: boolean): void {
  // A failed read is actionable once it would endanger changed work. Hydration itself has not
  // changed user data; keeping its failure out of the route warning lets a clean trip navigate.
  if (ok) failed.delete(id);
  publish();
}

export function getPersistDurabilitySnapshot(): string { return snapshot; }
export function subscribePersistDurability(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isPersistDurabilityUnsafe(ids: readonly string[] = [...pending.keys(), ...failed]): boolean {
  return ids.some((id) => (pending.get(id) ?? 0) > 0 || failed.has(id));
}

export function resetPersistDurability(): void {
  pending.clear();
  failed.clear();
  publish();
}
