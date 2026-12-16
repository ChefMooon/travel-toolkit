import { slotStateEnvelope, useSaveSlotStore } from './saveSlotStore';
import { storageKey } from './persist';
import { withoutPersistWrite } from './persist/versionedStorage';
import type { CoordinatedResult } from './persist/types';
import type { SaveSlot } from './types';

// In-memory only: undo handles do not survive a reload. Cloud slots will need server-side
// undo expiry instead of comparing local references.

interface SlotState {
  slots: Array<SaveSlot | null>;
  labels: string[];
}

export interface SlotUndoHandle {
  readonly before: SlotState;
  readonly after: SlotState;
}

function captureSlotState(): SlotState {
  const { slots, labels } = useSaveSlotStore.getState();
  return { slots, labels };
}

// Runs a slot write and returns a handle that can revert it, or null when the write failed.
export function recordSlotUndo(mutate: () => boolean): SlotUndoHandle | null {
  const before = captureSlotState();
  if (!mutate()) {
    return null;
  }
  return { before, after: captureSlotState() };
}

// Store actions always replace the slots/labels arrays, so a reference mismatch means
// something else wrote since; refuse rather than clobber that change.
export function undoSlotChange(handle: SlotUndoHandle): boolean {
  const current = captureSlotState();
  if (current.slots !== handle.after.slots || current.labels !== handle.after.labels) {
    return false;
  }
  useSaveSlotStore.setState({ slots: handle.before.slots, labels: handle.before.labels });
  return true;
}

/** Opt-in undo for coordinated storage; the writer invokes the guard under its lock. */
export async function undoSlotChangeCoordinated(
  handle: SlotUndoHandle,
  write: (value: ReturnType<typeof slotStateEnvelope>, guard: () => boolean) => Promise<CoordinatedResult<'equal' | 'written'>>,
): Promise<CoordinatedResult<'equal' | 'written'>> {
  const unchanged = () => {
    const current = captureSlotState();
    return current.slots === handle.after.slots && current.labels === handle.after.labels;
  };
  if (!unchanged()) return { ok: false, reason: 'conflict' };
  const envelope = slotStateEnvelope(handle.before);
  const result = await write(envelope, unchanged);
  if (!result.ok) return result;
  if (!unchanged()) return { ok: false, reason: 'conflict' };
  withoutPersistWrite(storageKey('saveSlots'), envelope, () => useSaveSlotStore.setState(handle.before));
  const current = captureSlotState();
  return current.slots === handle.before.slots && current.labels === handle.before.labels
    ? result : { ok: false, reason: 'conflict' };
}
