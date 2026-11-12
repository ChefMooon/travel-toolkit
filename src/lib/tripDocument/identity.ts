import type { TripSnapshot } from '@/store/types';

export type TripRef = { tripId: string; uuid?: string };

export function refOfSnapshot(snapshot: { tripId: string; meta?: { uuid: string } }): TripRef {
  return { tripId: snapshot.tripId, ...(snapshot.meta?.uuid ? { uuid: snapshot.meta.uuid } : {}) };
}

export function refOfSlot(slot: { tripId?: string; data: TripSnapshot }): TripRef {
  return { tripId: slot.tripId ?? slot.data.tripId, ...(slot.data.meta?.uuid ? { uuid: slot.data.meta.uuid } : {}) };
}

export function sameTrip(a: TripRef, b: TripRef): boolean {
  if (a.uuid && b.uuid) return a.uuid === b.uuid;
  return a.tripId === b.tripId;
}
