import { useTripStore } from './tripStore';

// In-memory only (never persisted): remembers that the last import brought in a trip whose uuid (or trip ID when there is no uuid) is
// already stored in a slot, so saving it would silently replace that slot's version.
// Set by the import flow (useImportTrip). Quick save (saveActions) asks for confirmation once while
// this matches the live trip; any save clears it, and so does any later change of trip identity
// (load, new trip, trip ID edit), watched below.
let guardedToken: string | null = null;
let stopWatchingTrip: (() => void) | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

// Subscribed lazily (only while guarding) so importing this module never touches the trip store.
function watchTripIdentity() {
  stopWatchingTrip?.();
  const { tripIdentityRevision } = useTripStore.getState();
  stopWatchingTrip = useTripStore.subscribe((state) => {
    if (state.tripIdentityRevision !== tripIdentityRevision) clearImportedTripGuard();
  });
}

export function guardTokenOf(snapshot: { tripId: string; meta?: { uuid: string } }): string {
  return snapshot.meta?.uuid ?? snapshot.tripId;
}

export function markImportedTripMatchesSlot(token: string): void {
  if (guardedToken === token) return;
  guardedToken = token;
  watchTripIdentity();
  emit();
}

export function clearImportedTripGuard(): void {
  if (guardedToken === null) return;
  guardedToken = null;
  stopWatchingTrip?.();
  stopWatchingTrip = null;
  emit();
}

export function getImportedTripGuard(): string | null {
  return guardedToken;
}

/** True only while the live trip is the imported trip that matched a stored slot. */
export function shouldConfirmFirstSave(token: string): boolean {
  return guardedToken !== null && guardedToken === token;
}

export function subscribeImportedTripGuard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
