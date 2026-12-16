import { createPersistedStore, readRecord, storageKey } from './persist';
import { withoutPersistWrite } from './persist/versionedStorage';
import type { CoordinatedResult } from './persist/types';
import { writeCoordinatedStore } from './persist/createPersistedStore';
import {
  MAX_SAVE_SLOTS,
  MAX_SLOT_LABEL_LENGTH,
  MAX_TRIP_NAME_LENGTH,
  SAVE_SLOT_SCHEMA_VERSION,
  TRIP_DOC_SCHEMA_VERSION,
  type TripMeta,
  getDefaultSlotLabel,
  normalizeExtraCurrencies,
  type SaveSlot,
  type TripSnapshot,
  type PersistedSlotV2,
} from './types';
import { useToastStore } from './toastStore';
import { generateUniqueTripId } from './tripId';
import { normalizeCostLinks, normalizeStops } from './tripRoute';
import { normalizeTripDates, hasRequiredTripShape, validateTripFields } from '@/lib/tripDocument';
import type { TripContent } from '@/lib/tripDocument';
import { reportDataIssues } from '@/lib/dataIssues';
import { isRecord } from '@/lib/isRecord';
import { ensureTripMeta, forkTripMeta, isValidTripMeta, UUID_RE, newUuid } from '@/lib/tripDocument/meta';
import { migrateTripDocument } from '@/lib/tripDocument/migrate';
import { sameTrip, refOfSlot, refOfSnapshot, type TripRef } from '@/lib/tripDocument';
import { isReadableSlotSchema } from './types';
import i18n from '@/i18n';
import type { TripSaveIntent } from './tripStore';

interface SaveSlotStore {
  slots: Array<SaveSlot | null>;
  labels: string[];
  saveToSlot: (slotIndex: number, tripSnapshot: TripSnapshot) => Promise<SaveResult>;
  verifySavedSlot: (slotIndex: number) => Promise<CoordinatedResult<'equal' | 'written'>>;
  loadFromSlot: (slotIndex: number) => TripSnapshot | null;
  saveCopyToSlot: (slotIndex: number, sourceSnapshot: TripSnapshot, takenIds: string[]) => Promise<SaveCopyResult>;
}

export type SaveResult = CoordinatedResult<'equal' | 'written'> | { ok: false; reason: 'validation' };
export type SaveCopyResult = { ok: true; tripId: string } | { ok: false; reason: 'validation' | 'blocked' | 'io' | 'conflict' | 'unavailable' };

type WorkingTripBridge = { getUuid: () => string; adoptMeta: (meta: TripMeta) => void };
let workingTripBridge: WorkingTripBridge | null = null;

export function registerWorkingTripBridge(bridge: WorkingTripBridge | null): void {
  workingTripBridge = bridge;
}

// Slot record v2 and the sync contract are documented in docs/data-sync-readiness.md.

type PersistedSaveSlotStore = { slots?: unknown; labels?: unknown };

const DEFAULT_LABELS = Array.from({ length: MAX_SAVE_SLOTS }, (_, index) => getDefaultSlotLabel(index));
const PRESERVED_UNSUPPORTED_DOCUMENT_SLOT = Symbol('preservedUnsupportedDocumentSlot');
type InternallyPreservedSlot = SaveSlot & { [PRESERVED_UNSUPPORTED_DOCUMENT_SLOT]?: unknown };

function isPreservedSlot(slot: SaveSlot): boolean {
  return (slot as InternallyPreservedSlot)[PRESERVED_UNSUPPORTED_DOCUMENT_SLOT] !== undefined
    || isNewerSlotSchema(slot.schemaVersion)
    || (isRecord(slot.data?.meta) && typeof slot.data.meta.schemaVersion === 'number' && slot.data.meta.schemaVersion > TRIP_DOC_SCHEMA_VERSION);
}

const SLOT_FIELD_FALLBACK: TripContent = {
  tripId: '', tripName: '', globalMarkup: 0, couples: [], nonPayingTravellers: [], costs: [], stops: [],
  extraCurrencies: [], exchangeRates: [], region: 'Europe', targetCurrency: 'USD', tripStartDate: '', tripEndDate: '',
};

function createDefaultState(): Pick<SaveSlotStore, 'slots' | 'labels'> {
  return {
    slots: Array.from({ length: MAX_SAVE_SLOTS }, () => null),
    labels: [...DEFAULT_LABELS],
  };
}

function isValidSlotIndex(slotIndex: number): boolean {
  return Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < MAX_SAVE_SLOTS;
}

function ensureSlotArrayLength(slots: Array<SaveSlot | null>): Array<SaveSlot | null> {
  return Array.from({ length: MAX_SAVE_SLOTS }, (_, index) => slots[index] ?? null);
}

function ensureLabelArrayLength(labels: string[]): string[] {
  return Array.from({ length: MAX_SAVE_SLOTS }, (_, index) => {
    const label = labels[index]?.trim();
    return (label || getDefaultSlotLabel(index)).slice(0, MAX_SLOT_LABEL_LENGTH);
  });
}

export function deriveSlotSummary(data: TripSnapshot): Pick<SaveSlot, 'tripId' | 'tripName' | 'coupleCount' | 'costCount' | 'targetCurrency'> {
  return { tripId: data.tripId, tripName: data.tripName, coupleCount: data.couples.length, costCount: data.costs.length, targetCurrency: data.targetCurrency };
}

function isNewerSlotSchema(v: unknown): v is number {
  return typeof v === 'number' && v > SAVE_SLOT_SCHEMA_VERSION;
}

function toPersisted(slot: SaveSlot | null): PersistedSlotV2 | SaveSlot | null {
  if (!slot) return null;
  const preserved = (slot as InternallyPreservedSlot)[PRESERVED_UNSUPPORTED_DOCUMENT_SLOT];
  if (preserved !== undefined) return preserved as SaveSlot;
  if (isRecord(slot.data?.meta) && typeof slot.data.meta.schemaVersion === 'number' && slot.data.meta.schemaVersion > TRIP_DOC_SCHEMA_VERSION) return slot;
  if (isNewerSlotSchema(slot.schemaVersion)) return slot;
  return { id: slot.id, slotIndex: slot.slotIndex, schemaVersion: slot.schemaVersion, label: slot.label, savedAt: slot.savedAt, origin: slot.origin, sortOrder: slot.sortOrder, data: slot.data };
}

/** Capture the exact envelope used by slot writes without publishing state. */
export function slotStateEnvelope(state: { slots: Array<SaveSlot | null>; labels: string[] }) {
  return { state: { slots: state.slots.map(toPersisted), labels: [...state.labels] }, version: 1 };
}

function sanitizeSnapshot(snapshot: TripSnapshot): TripSnapshot {
  const sanitized = { ...snapshot } as TripSnapshot & { theme?: unknown };
  const meta = sanitized.meta;
  delete sanitized.meta;
  delete sanitized.theme;
  const { value: dates } = normalizeTripDates(sanitized.tripStartDate, sanitized.tripEndDate);
  sanitized.tripStartDate = dates.tripStartDate;
  sanitized.tripEndDate = dates.tripEndDate;
  // Normalize links against the stop list, then re-add stops last so key order (and so the JSON
  // comparison) is identical for old slots without stops and live snapshots.
  const stops = normalizeStops(sanitized.stops);
  if (Array.isArray(sanitized.costs)) sanitized.costs = normalizeCostLinks(sanitized.costs, stops);
  delete sanitized.stops;
  sanitized.stops = stops;
  const extraCurrencies = normalizeExtraCurrencies(sanitized.extraCurrencies);
  delete sanitized.extraCurrencies;
  if (extraCurrencies.length > 0) sanitized.extraCurrencies = extraCurrencies;
  if (meta !== undefined) sanitized.meta = meta;
  return sanitized;
}

function comparisonProjection(snapshot: TripSnapshot): TripSnapshot {
  const copy = sanitizeSnapshot(snapshot);
  delete copy.meta;
  copy.exchangeRates = copy.exchangeRates.map((rate) => {
    const stripped = { ...rate };
    delete stripped.fetchedAt;
    delete stripped.asOf;
    delete stripped.source;
    return stripped;
  });
  return copy;
}

function snapshotsEqual(a: TripSnapshot, b: TripSnapshot): boolean {
  return JSON.stringify(comparisonProjection(a)) === JSON.stringify(comparisonProjection(b));
}

export function findRelatedOlderSlotIndex(
  slots: Array<SaveSlot | null>,
  tripSnapshot: TripSnapshot
): number {
  return ensureSlotArrayLength(slots).findIndex(
    (slot) => slot !== null && slot !== undefined && sameTrip(refOfSlot(slot), refOfSnapshot(tripSnapshot)) && !snapshotsEqual(slot.data, tripSnapshot)
  );
}

export type TripSaveStatus =
  | { type: 'saved'; slotIndex: number }
  | { type: 'unsaved-changes'; slotIndex: number }
  | { type: 'not-saved'; hasUnsavedChanges: boolean };

export function getTripSaveStatus(
  slots: Array<SaveSlot | null>,
  tripSnapshot: TripSnapshot,
  isDirty: boolean
): TripSaveStatus {
  const relatedSlotIndex = findRelatedOlderSlotIndex(slots, tripSnapshot);
  if (relatedSlotIndex >= 0) {
    return { type: 'unsaved-changes', slotIndex: relatedSlotIndex };
  }

  const currentSlotIndex = findSlotIndexByTrip(slots, refOfSnapshot(tripSnapshot));
  if (currentSlotIndex >= 0) {
    return { type: 'saved', slotIndex: currentSlotIndex };
  }

  return { type: 'not-saved', hasUnsavedChanges: isDirty };
}

function normalizePersistedSlot(
  rawSlot: unknown,
  slotIndex: number,
  labels: string[]
): SaveSlot | null {
  if (!rawSlot || typeof rawSlot !== 'object') {
    return null;
  }

  const slot = rawSlot as Partial<SaveSlot>;
  const data = slot.data;

  if (isNewerSlotSchema(slot.schemaVersion)) {
    const rawData: Record<string, unknown> = isRecord(data) ? data : {};
    return {
      ...slot,
      id: typeof slot.id === 'string' ? slot.id : `unavailable-${slotIndex}`,
      slotIndex,
      sortOrder: slotIndex,
      origin: 'local',
      tripId: String(slot.tripId ?? rawData.tripId ?? ''),
      tripName: String(slot.tripName ?? rawData.tripName ?? ''),
      coupleCount: 0,
      costCount: 0,
      targetCurrency: '',
      data: {
        ...SLOT_FIELD_FALLBACK,
        ...rawData,
        couples: Array.isArray(rawData.couples) ? rawData.couples : [],
        costs: Array.isArray(rawData.costs) ? rawData.costs : [],
        nonPayingTravellers: Array.isArray(rawData.nonPayingTravellers) ? rawData.nonPayingTravellers : [],
        stops: Array.isArray(rawData.stops) ? rawData.stops : [],
        exchangeRates: Array.isArray(rawData.exchangeRates) ? rawData.exchangeRates : [],
      } as TripSnapshot,
      [PRESERVED_UNSUPPORTED_DOCUMENT_SLOT]: rawSlot,
    } as InternallyPreservedSlot;
  }

  if (isRecord(data) && isRecord(data.meta) && typeof data.meta.schemaVersion === 'number' && data.meta.schemaVersion > TRIP_DOC_SCHEMA_VERSION) {
    const id = typeof slot.id === 'string' ? slot.id : `unavailable-${slotIndex}`;
    const snapshot = data as unknown as TripSnapshot;
    const preserved: InternallyPreservedSlot = {
      ...slot,
      id,
      origin: 'local',
      slotIndex,
      sortOrder: slotIndex,
      tripId: typeof slot.tripId === 'string' ? slot.tripId : (typeof data.tripId === 'string' ? data.tripId : ''),
      tripName: typeof slot.tripName === 'string' ? slot.tripName : (typeof data.tripName === 'string' ? data.tripName : ''),
      coupleCount: typeof slot.coupleCount === 'number' ? slot.coupleCount : 0,
      costCount: typeof slot.costCount === 'number' ? slot.costCount : 0,
      targetCurrency: typeof slot.targetCurrency === 'string' ? slot.targetCurrency : '',
      data: snapshot,
      [PRESERVED_UNSUPPORTED_DOCUMENT_SLOT]: rawSlot,
    } as InternallyPreservedSlot;
    return preserved;
  }

  if (!data) {
    return null;
  }

  const snapshot = sanitizeSnapshot(data as TripSnapshot);
  if (!hasRequiredTripShape(snapshot)) return null;
  const normalized = validateTripFields(snapshot as unknown as Record<string, unknown>, SLOT_FIELD_FALLBACK);
  const dataSnapshot = normalized.value as TripSnapshot;
  reportDataIssues('save-slots', normalized.issues);

  const summary = deriveSlotSummary(dataSnapshot);
  return {
    id: typeof slot.id === 'string' && slot.id.length ? slot.id : newUuid(),
    origin: 'local', sortOrder: slotIndex, slotIndex,
    schemaVersion: typeof slot.schemaVersion === 'number' ? slot.schemaVersion : SAVE_SLOT_SCHEMA_VERSION,
    label: (typeof slot.label === 'string' ? slot.label : labels[slotIndex] ?? getDefaultSlotLabel(slotIndex)).slice(
      0,
      MAX_SLOT_LABEL_LENGTH
    ),
    ...summary,
    savedAt: typeof slot.savedAt === 'string' ? slot.savedAt : new Date().toISOString(),
    data: dataSnapshot,
  };
}

export function normalizePersistedSaveSlotState(
  persisted: PersistedSaveSlotStore | undefined
): Pick<SaveSlotStore, 'slots' | 'labels'> {
  const base = createDefaultState();
  if (!persisted) {
    return base;
  }

  const labels = ensureLabelArrayLength(Array.isArray(persisted.labels) ? persisted.labels : base.labels);
  const rawSlots = Array.isArray(persisted.slots) ? persisted.slots : base.slots;
  const slots = Array.from({ length: MAX_SAVE_SLOTS }, (_, index) =>
    normalizePersistedSlot(rawSlots[index], index, labels)
  );

  return {
    slots,
    labels,
  };
}

function migrateSlot(slot: SaveSlot): SaveSlot | null {
  if (isReadableSlotSchema(slot.schemaVersion) && (slot.data.meta?.schemaVersion ?? 0) <= TRIP_DOC_SCHEMA_VERSION) {
    return { ...slot, data: sanitizeSnapshot(slot.data) };
  }

  return null;
}

function findDuplicateTripId(
  slots: Array<SaveSlot | null>,
  tripId: string,
  targetSlotIndex: number
): number {
  return slots.findIndex((slot, index) => index !== targetSlotIndex && slot?.tripId === tripId);
}

// Lets the UI check for a duplicate trip ID before writing, instead of relying on the toast.
export function findSlotIndexByTripId(
  slots: Array<SaveSlot | null>,
  tripId: string,
  excludeIndex?: number
): number {
  return slots.findIndex((slot, index) => index !== excludeIndex && slot?.tripId === tripId);
}

export function findSlotIndexByTrip(slots: Array<SaveSlot | null>, ref: TripRef, excludeIndex?: number): number {
  return slots.findIndex((slot, index) => index !== excludeIndex && slot !== null && slot !== undefined && sameTrip(refOfSlot(slot), ref));
}

export function findSlotIndexByUuid(
  slots: Array<SaveSlot | null>,
  uuid: string | undefined,
  excludeIndex?: number
): number {
  if (uuid === undefined) return -1;
  return slots.findIndex((slot, index) => index !== excludeIndex && slot?.data.meta?.uuid === uuid);
}

// Same UTF-16 limit as the inputs' maxLength, but never ends on half of a surrogate pair (e.g. an emoji).
function truncateName(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function getCopyName(name: string): string {
  const source = name.trim() || i18n.t('untitledTrip');
  const suffixLength = i18n.t('tripCopyName', { name: '' }).length;
  const base = truncateName(source, Math.max(0, MAX_TRIP_NAME_LENGTH - suffixLength)).trimEnd();
  return truncateName(i18n.t('tripCopyName', { name: base }).trim(), MAX_TRIP_NAME_LENGTH);
}

function buildCopy(sourceSnapshot: TripSnapshot, slotTripIds: string[], takenIds: string[]): TripSnapshot | null {
  try {
    const copy = structuredClone(sourceSnapshot);
    const now = new Date().toISOString();
    copy.meta = forkTripMeta(ensureTripMeta(sourceSnapshot, now).meta, now);
    copy.tripId = generateUniqueTripId([...slotTripIds, sourceSnapshot.tripId, ...takenIds]);
    copy.tripName = getCopyName(sourceSnapshot.tripName);
    return copy;
  } catch { return null; }
}

function classifySlot(raw: unknown): 'null' | 'keep' | 'invalid' {
  if (raw === null || raw === undefined) return 'null';
  if (!isRecord(raw) || !isRecord(raw.data)) return 'invalid';
  return hasRequiredTripShape(sanitizeSnapshot(raw.data as unknown as TripSnapshot)) ? 'keep' : 'invalid';
}

function prepareSlotSave(slotIndex: number, tripSnapshot: TripSnapshot, state: Pick<SaveSlotStore, 'slots' | 'labels'>) {
  if (!isValidSlotIndex(slotIndex)) return null;
  const now = new Date().toISOString();
  let snapshot = ensureTripMeta(sanitizeSnapshot(tripSnapshot), now);
  const slots = ensureSlotArrayLength(state.slots);
  const labels = ensureLabelArrayLength(state.labels);
  const duplicateIndex = findDuplicateTripId(slots, snapshot.tripId, slotIndex);
  if (duplicateIndex >= 0) {
    useToastStore.getState().pushToast({ type: 'warning', title: i18n.t('duplicateTripIdTitle'), message: i18n.t('duplicateTripIdSlotMessage', { id: snapshot.tripId, slot: labels[duplicateIndex] ?? getDefaultSlotLabel(duplicateIndex) }) });
    return null;
  }
  let adopted: TripMeta | undefined;
  const originalUuid = snapshot.meta.uuid;
  if (findSlotIndexByUuid(slots, originalUuid, slotIndex) >= 0) {
    const forkMeta = forkTripMeta(snapshot.meta, now);
    snapshot = { ...snapshot, meta: forkMeta };
    if (workingTripBridge?.getUuid() === originalUuid) adopted = forkMeta;
  }
  const slot: SaveSlot = {
    id: slots[slotIndex]?.id ?? newUuid(), origin: 'local', sortOrder: slotIndex, slotIndex,
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION, label: labels[slotIndex] ?? getDefaultSlotLabel(slotIndex),
    ...deriveSlotSummary(snapshot), savedAt: new Date().toISOString(), data: snapshot,
  };
  slots[slotIndex] = slot;
  return { slots, labels, slot, adopted };
}

export const useSaveSlotStore = createPersistedStore<SaveSlotStore, { slots: Array<PersistedSlotV2 | SaveSlot | null>; labels: string[] }>({
  id: 'saveSlots',
  version: 1,
  scope: 'sync',
  partialize: (state) => ({ slots: state.slots.map(toPersisted), labels: state.labels }),
  validate: (persisted, current) => {
    const record = readRecord(persisted);
    const normalized = normalizePersistedSaveSlotState(record.value as PersistedSaveSlotStore);
    return { value: { ...current, ...normalized }, issues: record.issues };
  },
  needsMigration: (state) => {
    if (!Array.isArray(state.slots) || state.slots.length > MAX_SAVE_SLOTS) return true;
    return state.slots.some((raw) => {
      if (raw === null || raw === undefined) return false;
      if (!isRecord(raw)) return true;
      if (isNewerSlotSchema(raw.schemaVersion)) return false;
      return classifySlot(raw) === 'invalid' || raw.schemaVersion !== SAVE_SLOT_SCHEMA_VERSION
        || typeof raw.id !== 'string' || !raw.id || raw.origin !== 'local'
        || typeof raw.sortOrder !== 'number' || !Number.isFinite(raw.sortOrder)
        || !isRecord(raw.data) || !isValidTripMeta(raw.data.meta) || 'theme' in raw.data || 'tripId' in raw;
    });
  },
  migrate: (state, _version, ctx) => {
    const quarantine: { reason: string; raw: unknown }[] = [];
    const handedOut = new Set<string>();
    const rawSlots = Array.isArray(state.slots) ? state.slots : [];
    const slots = Array.from({ length: MAX_SAVE_SLOTS }, (_, index) => {
      if (!Array.isArray(state.slots)) return null;
      const raw = rawSlots[index];
      const classification = classifySlot(raw);
      if (classification === 'null') return null;
      if (isRecord(raw) && isNewerSlotSchema(raw.schemaVersion)) return raw as unknown as SaveSlot;
      if (classification === 'invalid') {
        quarantine.push({ reason: 'invalid-slot', raw: { slotIndex: index, slot: raw } });
        return null;
      }
      if (!isRecord(raw) || !isRecord(raw.data)) return null;
      const savedAt = typeof raw.savedAt === 'string' ? raw.savedAt : ctx.now();
      const label = typeof raw.label === 'string' ? raw.label : (Array.isArray(state.labels) && typeof state.labels[index] === 'string' ? state.labels[index] as string : getDefaultSlotLabel(index));
      const tripId = String(raw.data.tripId ?? '');
      const peer = ctx.peer('trip');
      const peerMeta = isRecord(peer?.meta) ? peer.meta : null;
      const peerUuid = peerMeta && peer && sameTrip({ tripId: typeof peer.tripId === 'string' ? peer.tripId : '' }, { tripId }) && typeof peerMeta.uuid === 'string' && UUID_RE.test(peerMeta.uuid) && !handedOut.has(tripId)
        ? (handedOut.add(tripId), peerMeta.uuid) : undefined;
      const result = migrateTripDocument(sanitizeSnapshot(raw.data as unknown as TripSnapshot), { peerUuid: (id) => id === tripId ? peerUuid : undefined, fallbackUpdatedAt: savedAt, now: ctx.now() });
      if (result.kind === 'invalid') {
        quarantine.push({ reason: 'invalid-slot', raw: { slotIndex: index, slot: raw } });
        return null;
      }
      if (result.kind === 'unsupported') return raw as unknown as SaveSlot;
      const data = result.doc as unknown as TripSnapshot;
      return { id: typeof raw.id === 'string' && raw.id ? raw.id : ctx.newUuid(), slotIndex: index, schemaVersion: SAVE_SLOT_SCHEMA_VERSION, label: label.slice(0, MAX_SLOT_LABEL_LENGTH), savedAt, origin: 'local', sortOrder: index, data, ...deriveSlotSummary(data) };
    });
    if (Array.isArray(state.slots)) {
      rawSlots.slice(MAX_SAVE_SLOTS).forEach((slot, offset) => {
        if (slot !== null && slot !== undefined) quarantine.push({ reason: 'slot-overflow', raw: { slotIndex: MAX_SAVE_SLOTS + offset, slot } });
      });
    } else if (state.slots !== undefined) {
      quarantine.push({ reason: 'slots-not-array', raw: state.slots });
    }
    return { kind: 'ok', state: { ...state, slots: slots.map((slot) => toPersisted(slot as SaveSlot | null)), labels: state.labels } as unknown as Record<string, unknown>, issues: [], quarantine };
  },
},
    (_set, get) => {
      return {
        ...createDefaultState(),

      verifySavedSlot: async (slotIndex) => {
        if (!isValidSlotIndex(slotIndex) || !get().slots[slotIndex]) return { ok: false, reason: 'io' };
        return writeCoordinatedStore('saveSlots', { state: { slots: get().slots.map(toPersisted), labels: get().labels }, version: 1 });
      },

      saveToSlot: async (slotIndex, tripSnapshot) => {
        let serialized: string;
        try { serialized = JSON.stringify(tripSnapshot); } catch { return { ok: false, reason: 'validation' }; }
        const result = await saveToSlotCoordinated(slotIndex, {
          snapshot: JSON.parse(serialized) as TripSnapshot,
          serialized,
          identityRevision: -1,
          dateDraftError: '',
        }, () => true, (value, guard) => writeCoordinatedStore('saveSlots', value, guard));
        if (result.ok && result.adopted) workingTripBridge?.adoptMeta(result.adopted);
        return result;
      },

      loadFromSlot: (slotIndex) => {
        if (!isValidSlotIndex(slotIndex)) {
          return null;
        }

        const slots = ensureSlotArrayLength(get().slots);
        const slot = slots[slotIndex];
        if (!slot) {
          return null;
        }

        const migrated = migrateSlot(slot);
        if (!migrated) {
          useToastStore.getState().pushToast({
            type: 'error',
            title: i18n.t('unsupportedSaveTitle'),
            message: i18n.t('unsupportedSaveMessage'),
          });
          return null;
        }

        return migrated.data;
      },

      saveCopyToSlot: (slotIndex, sourceSnapshot, takenIds) => saveCopyToSlotCoordinated(
        slotIndex,
        sourceSnapshot,
        takenIds,
        () => true,
        (value, guard) => writeCoordinatedStore('saveSlots', value, guard),
      ),
      };
    }
);

/** Prepare a slot save now, then publish it only if its captured intent is still current. */
export async function saveToSlotCoordinated(
  slotIndex: number,
  intent: TripSaveIntent,
  intentCurrent: () => boolean,
  write: (value: ReturnType<typeof slotStateEnvelope>, guard: () => boolean) => Promise<CoordinatedResult<'equal' | 'written'>>,
): Promise<{ ok: true; value: 'equal' | 'written'; adopted?: TripMeta } | { ok: false; reason: 'validation' | 'blocked' | 'io' | 'conflict' | 'unavailable' }> {
  const before = useSaveSlotStore.getState();
  let captured: TripSnapshot;
  try { captured = JSON.parse(intent.serialized) as TripSnapshot; }
  catch { return { ok: false, reason: 'validation' }; }
  const prepared = prepareSlotSave(slotIndex, captured, before);
  if (!prepared) return { ok: false, reason: 'validation' };
  const unchanged = () => {
    const current = useSaveSlotStore.getState();
    return current.slots === before.slots && current.labels === before.labels && intentCurrent();
  };
  if (!unchanged()) return { ok: false, reason: 'conflict' };
  const envelope = slotStateEnvelope(prepared);
  const result = await write(envelope, unchanged);
  if (!result.ok) return result;
  if (!unchanged()) return { ok: false, reason: 'conflict' };
  withoutPersistWrite(storageKey('saveSlots'), envelope, () => useSaveSlotStore.setState({ slots: prepared.slots, labels: prepared.labels }));
  const current = useSaveSlotStore.getState();
  if (current.slots !== prepared.slots || current.labels !== prepared.labels || !intentCurrent()) return { ok: false, reason: 'conflict' };
  return { ok: true, value: result.value, adopted: prepared.adopted };
}

export async function saveCopyToSlotCoordinated(
  slotIndex: number,
  sourceSnapshot: TripSnapshot,
  takenIds: string[],
  sourceCurrent: () => boolean,
  write: (value: ReturnType<typeof slotStateEnvelope>, guard: () => boolean) => Promise<CoordinatedResult<'equal' | 'written'>>,
): Promise<SaveCopyResult> {
  const before = useSaveSlotStore.getState();
  const copy = buildCopy(sourceSnapshot, before.slots.flatMap((slot) => slot ? [slot.tripId] : []), takenIds);
  if (!copy) return { ok: false, reason: 'validation' };
  const intent: TripSaveIntent = { snapshot: copy, serialized: JSON.stringify(copy), identityRevision: -1, dateDraftError: '' };
  const result = await saveToSlotCoordinated(slotIndex, intent, sourceCurrent, write);
  return result.ok ? { ok: true, tripId: copy.tripId } : result;
}

export type CoordinatedSlotEdit = 'clear' | 'swap' | 'rename' | 'rename-trip';

export async function editSlotStateCoordinated(
  edit: CoordinatedSlotEdit,
  args: { slotIndex: number; otherIndex?: number; value?: string },
  write: (value: ReturnType<typeof slotStateEnvelope>, guard: () => boolean) => Promise<CoordinatedResult<'equal' | 'written'>>,
  intentCurrent: () => boolean = () => true,
): Promise<CoordinatedResult<'equal' | 'written'>> {
  const rawBefore = useSaveSlotStore.getState();
  const before = { slots: ensureSlotArrayLength(rawBefore.slots), labels: ensureLabelArrayLength(rawBefore.labels) };
  const slots = [...before.slots];
  const labels = [...before.labels];
  const i = args.slotIndex;
  if (!isValidSlotIndex(i)) return { ok: false, reason: 'blocked' };
  if (edit === 'clear') slots[i] = null;
  if (edit === 'swap') {
    const j = args.otherIndex;
    if (j === undefined || !isValidSlotIndex(j) || i === j) return { ok: false, reason: 'blocked' };
    const first = slots[i] ? { ...slots[i]!, slotIndex: j, sortOrder: j, label: labels[j] ?? getDefaultSlotLabel(j) } : null;
    const second = slots[j] ? { ...slots[j]!, slotIndex: i, sortOrder: i, label: labels[i] ?? getDefaultSlotLabel(i) } : null;
    slots[i] = second; slots[j] = first;
  }
  if (edit === 'rename') {
    const normalized = (args.value?.trim() || getDefaultSlotLabel(i)).slice(0, MAX_SLOT_LABEL_LENGTH);
    labels[i] = normalized;
    const existing = slots[i];
    if (existing && !isPreservedSlot(existing)) slots[i] = { ...existing, label: normalized };
  }
  if (edit === 'rename-trip') {
    const existing = slots[i];
    const normalized = truncateName((args.value ?? '').trim(), MAX_TRIP_NAME_LENGTH);
    if (!existing || !normalized || isPreservedSlot(existing)) return { ok: false, reason: 'blocked' };
    const data = { ...existing.data, tripName: normalized };
    slots[i] = { ...existing, data, ...deriveSlotSummary(data) };
  }
  const unchanged = () => {
    const current = useSaveSlotStore.getState();
    return current.slots === rawBefore.slots && current.labels === rawBefore.labels && intentCurrent();
  };
  const next = { slots, labels };
  const nextIsCurrent = () => {
    const current = useSaveSlotStore.getState();
    return current.slots === next.slots && current.labels === next.labels && intentCurrent();
  };
  if (!unchanged()) return { ok: false, reason: 'conflict' };
  const envelope = slotStateEnvelope(next);
  const result = await write(envelope, unchanged);
  if (!result.ok || !unchanged()) return result.ok ? { ok: false, reason: 'conflict' } : result;
  withoutPersistWrite(storageKey('saveSlots'), envelope, () => useSaveSlotStore.setState(next));
  return nextIsCurrent() ? result : { ok: false, reason: 'conflict' };
}
