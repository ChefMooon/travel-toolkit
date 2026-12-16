import i18n from '@/i18n';
import {
  clearImportedTripGuard,
  getImportedTripGuard,
  guardTokenOf,
  markImportedTripMatchesSlot,
  shouldConfirmFirstSave,
} from '@/store/importedTripGuard';
import { editSlotStateCoordinated, findSlotIndexByTripId, getTripSaveStatus, saveCopyToSlotCoordinated, slotStateEnvelope, useSaveSlotStore, type SaveCopyResult, type CoordinatedSlotEdit } from '@/store/saveSlotStore';
import { undoSlotChangeCoordinated, type SlotUndoHandle } from '@/store/slotUndo';
import { useToastStore } from '@/store/toastStore';
import { useTripStore } from '@/store/tripStore';
import { getDefaultSlotLabel, type TripSnapshot } from '@/store/types';
import { captureTripSaveIntent, completeTripSaveIntent, isTripSaveIntentCurrent } from '@/store/tripStore';
import { saveToSlotCoordinated } from '@/store/saveSlotStore';
import { writeCoordinatedStore } from '@/store/persist/createPersistedStore';

// Plain functions (no React) keep panel and trip-page saves on one coordinated write path.
// Callers own UI follow-ups such as the save-continuation contract.

export type QuickSaveResult =
  | { type: 'saved'; slotIndex: number }
  | { type: 'already-saved'; slotIndex: number }
  | { type: 'needs-confirm'; slotIndex: number }
  | { type: 'no-home' }
  | { type: 'blocked' }
  | { type: 'failed'; reason: 'blocked' | 'io' | 'validation' | 'conflict' | 'unavailable' };

export type SaveToSlotResult =
  | { type: 'saved'; slotIndex: number }
  | { type: 'duplicate'; slotIndex: number }
  | { type: 'blocked' }
  | { type: 'failed'; reason: 'blocked' | 'io' | 'validation' | 'conflict' | 'unavailable' };

interface QuickSaveOptions {
  /** The user already confirmed overwriting the slot an imported trip matched. */
  confirmed?: boolean;
  /** Show the "Saved to …" toast (with Undo). Off when the caller follows up itself. */
  notify?: boolean;
}

export function slotLabel(slotIndex: number): string {
  return useSaveSlotStore.getState().labels?.[slotIndex] ?? getDefaultSlotLabel(slotIndex);
}

function pushDateDraftWarning() {
  useToastStore.getState().pushToast({
    type: 'warning',
    title: i18n.t('tripDatesNeedAttention'),
    message: i18n.t('invalidTripDateDraft'),
  });
}

/** Reverts a slot write, or explains why it cannot (something else wrote to the slots since). */
export async function undoSlotWrite(handle: SlotUndoHandle): Promise<boolean> {
  const result = await undoSlotChangeCoordinated(handle, (value, guard) => writeCoordinatedStore('saveSlots', value, guard));
  if (result.ok) return true;
  useToastStore.getState().pushToast({
    type: 'warning',
    title: i18n.t('undoFailedTitle'),
    message: i18n.t('slotUndoUnavailable'),
  });
  return false;
}

export function editSaveSlot(edit: CoordinatedSlotEdit, slotIndex: number, otherIndex?: number, value?: string, intentCurrent?: () => boolean) {
  return editSlotStateCoordinated(edit, { slotIndex, otherIndex, value },
    (envelope, guard) => writeCoordinatedStore('saveSlots', envelope, guard), intentCurrent);
}

/**
 * Saves the live trip over its home slot (the slot holding its trip ID).
 *
 * Undo vs. dirty state: after a save the trip is marked clean (the baseline moves to the saved
 * snapshot). isDirty is not derived from the slots (only history undo/redo recompute it), so
 * Undo puts the trip's previous clean baseline back as well: isDirty is true again whenever the
 * live trip differs from what was last known clean, which the unsaved-changes guard relies on.
 * The baseline is restored only when the slot Undo succeeds (it refuses once the slots changed)
 * and only while nothing else (another save, a load, a new trip) has moved the baseline since.
 */
export async function quickSaveActiveTrip({ confirmed = false, notify = true }: QuickSaveOptions = {}): Promise<QuickSaveResult> {
  const trip = useTripStore.getState();
  if (trip.dateDraftError) {
    pushDateDraftWarning();
    return { type: 'blocked' };
  }

  const intent = captureTripSaveIntent();
  const snapshot = intent.snapshot;
  const { slots } = useSaveSlotStore.getState();
  const status = getTripSaveStatus(slots, snapshot, trip.isDirty);
  if (status.type === 'not-saved') return { type: 'no-home' };

  const slotIndex = status.slotIndex;
  if (status.type === 'saved') {
    const slotState = useSaveSlotStore.getState();
    const slotsBefore = slotState.slots;
    const labelsBefore = slotState.labels;
    const verified = await writeCoordinatedStore('saveSlots', slotStateEnvelope(slotState));
    if (!verified.ok) return { type: 'failed', reason: verified.reason };
    const slotStateAfter = useSaveSlotStore.getState();
    if (!isTripSaveIntentCurrent(intent) || slotStateAfter.slots !== slotsBefore || slotStateAfter.labels !== labelsBefore) {
      return { type: 'failed', reason: 'conflict' };
    }
    if (notify) {
      useToastStore.getState().pushToast({
        type: 'success',
        title: i18n.t('nothingToSaveTitle'),
        message: i18n.t('alreadySavedToSlot', { slot: slotLabel(slotIndex) }),
      });
    }
    return { type: 'already-saved', slotIndex };
  }

  if (!confirmed && shouldConfirmFirstSave(guardTokenOf(snapshot))) return { type: 'needs-confirm', slotIndex };

  const beforeState = useSaveSlotStore.getState();
  const before = { slots: beforeState.slots, labels: beforeState.labels };
  const result = await saveToSlotCoordinated(slotIndex, intent, () => isTripSaveIntentCurrent(intent), async (value, guard) => {
    return writeCoordinatedStore('saveSlots', value, guard);
  });
  if (!result.ok) return { type: 'failed', reason: result.reason };
  const cleanToken = completeTripSaveIntent(intent, result.adopted);
  if (!cleanToken) return { type: 'failed', reason: 'io' };
  const afterState = useSaveSlotStore.getState();
  const handle: SlotUndoHandle = { before, after: { slots: afterState.slots, labels: afterState.labels } };
  const guardedToken = getImportedTripGuard() === guardTokenOf(snapshot) ? guardTokenOf(snapshot) : null;
  const identityRevision = trip.tripIdentityRevision;
  // Undo puts the slot's older version back, so the import guard that this save cleared comes back
  // too (the next quick save asks again), unless the trip identity changed in between.
  clearImportedTripGuard();
  if (notify) {
    useToastStore.getState().pushToast({
      type: 'success',
      title: i18n.t('tripSavedTitle'),
      message: i18n.t('tripSavedMessage', { slot: slotLabel(slotIndex) }),
      action: {
        label: i18n.t('undo'),
        onAction: () => {
          void undoSlotChangeCoordinated(handle, (value, guard) => writeCoordinatedStore('saveSlots', value, guard)).then((undo) => {
            if (!undo.ok) {
              useToastStore.getState().pushToast({ type: 'warning', title: i18n.t('undoFailedTitle'), message: i18n.t('slotUndoUnavailable') });
              return;
            }
            const current = useTripStore.getState();
            current.restoreCleanBaseline(cleanToken);
            if (guardedToken && guardTokenOf(current) === guardedToken && current.tripIdentityRevision === identityRevision) markImportedTripMatchesSlot(guardedToken);
          });
        },
      },
    });
  }
  return { type: 'saved', slotIndex };
}

/** Saves the live trip into a chosen slot; refuses (without writing) when another slot holds it. */
export async function saveActiveTripToSlot(slotIndex: number): Promise<SaveToSlotResult> {
  const trip = useTripStore.getState();
  if (trip.dateDraftError) {
    pushDateDraftWarning();
    return { type: 'blocked' };
  }

  const snapshot = trip.getSnapshot();
  const store = useSaveSlotStore.getState();
  const duplicateIndex = findSlotIndexByTripId(store.slots, snapshot.tripId, slotIndex);
  if (duplicateIndex >= 0) return { type: 'duplicate', slotIndex: duplicateIndex };

  const intent = captureTripSaveIntent();
  const result = await saveToSlotCoordinated(slotIndex, intent, () => isTripSaveIntentCurrent(intent), (value, guard) => writeCoordinatedStore('saveSlots', value, guard));
  if (!result.ok) return { type: 'failed', reason: result.reason };
  if (!completeTripSaveIntent(intent, result.adopted)) return { type: 'failed', reason: 'io' };
  clearImportedTripGuard();
  return { type: 'saved', slotIndex };
}

/** Writes a copy (new trip ID, "(copy)" name). The live trip and its home slot are never touched. */
export function saveCopy(sourceSnapshot: TripSnapshot, targetSlotIndex: number, sourceCurrent: () => boolean = () => true): Promise<SaveCopyResult> {
  const liveTripId = useTripStore.getState().tripId;
  return saveCopyToSlotCoordinated(targetSlotIndex, sourceSnapshot, [liveTripId], sourceCurrent,
    (value, guard) => writeCoordinatedStore('saveSlots', value, guard));
}
