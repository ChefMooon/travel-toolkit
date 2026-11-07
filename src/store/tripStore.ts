import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Couple, NonPayingTraveller, CostEntry, CostLocation, ExchangeRate, Region, Stop, TripSnapshot } from './types';
import {
  MAX_GROUPS,
  MAX_KIDS_PER_GROUP,
  MAX_COST_ENTRIES,
  MAX_TRIP_NAME_LENGTH,
  MAX_GROUP_NAME_LENGTH,
  MAX_COST_NAME_LENGTH,
  MAX_STOPS,
  normalizeExtraCurrencies,
} from './types';
import { isSameLocation, normalizeCostLinks, normalizeLocation, normalizeStops } from './tripRoute';
import { useToastStore } from './toastStore';
import i18n from '@/i18n';
import { useSaveSlotStore } from './saveSlotStore';
import { migrateLegacyThemePreferenceBeforeTripCleanup, useSettingsStore } from './settingsStore';
import { getAvailableCurrencies, getDefaultCurrency, REGION_LIST } from './types';
import { isValidDateOnly } from '@/lib/dateOnly';
import { generateTripId } from './tripId';

function generateId(): string {
  return crypto.randomUUID();
}

function hasDuplicateSavedTripId(tripId: string): boolean {
  return useSaveSlotStore.getState().slots.some((slot) => slot?.tripId === tripId);
}

function normalizeTripDates(start: unknown, end: unknown): { tripStartDate: string; tripEndDate: string } {
  const tripStartDate = typeof start === 'string' && isValidDateOnly(start) ? start : '';
  const tripEndDate = typeof end === 'string' && isValidDateOnly(end) ? end : '';
  if (tripEndDate && (!tripStartDate || tripEndDate < tripStartDate)) return { tripStartDate: '', tripEndDate: '' };
  return { tripStartDate, tripEndDate };
}

// Capture the old trip-owned theme before persistence hydration strips it.
migrateLegacyThemePreferenceBeforeTripCleanup();

interface TripStore {
  tripId: string;
  tripName: string;
  globalMarkup: number;
  couples: Couple[];
  nonPayingTravellers: NonPayingTraveller[];
  costs: CostEntry[];
  stops: Stop[];
  extraCurrencies: string[];
  exchangeRates: ExchangeRate[];
  region: Region;
  tripStartDate: string;
  tripEndDate: string;
  dateDraftError: string;
  targetCurrency: string;
  tripIdentityRevision: number;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;

  // Actions
  setTripId: (tripId: string) => void;
  setTripName: (name: string) => void;
  setGlobalMarkup: (markup: number) => void;
  setRegion: (region: Region) => void;
  setTripDates: (startDate: string, endDate: string) => void;
  setDateDraftError: (message: string) => void;
  setTargetCurrency: (currency: string) => void;

  // Couple actions
  addCouple: (name?: string) => string;
  removeCouple: (id: string) => void;
  renameCouple: (id: string, name: string) => void;
  reorderCouples: (orderedIds: string[]) => void;
  updateCoupleIcon: (id: string, iconIndex: number) => void;
  updateCoupleColor: (id: string, colorIndex: number) => void;

  // Non-paying traveller actions
  addNonPayingTraveller: (coupleId: string) => void;
  removeNonPayingTraveller: (id: string) => void;

  // Cost actions
  addCost: (cost: Omit<CostEntry, 'id' | 'sortOrder'>) => void;
  duplicateCost: (id: string) => void;
  editCost: (id: string, updates: Partial<Omit<CostEntry, 'id'>>) => void;
  deleteCost: (id: string) => void;
  deleteCosts: (costIds: string[]) => void;
  reorderCosts: (orderedIds: string[]) => void;
  bulkSetCurrency: (costIds: string[], currency: string) => void;
  /** Sets (or with undefined clears) the location of the given costs. Dangling locations are ignored. */
  bulkSetLocation: (costIds: string[], location: CostLocation | undefined) => void;

  // Stop (route) actions. Array order is route order.
  /** Returns the new stop id, or null when the label is empty or the stop limit is reached. */
  addStop: (stop: Omit<Stop, 'id'>) => string | null;
  updateStop: (id: string, updates: Partial<Omit<Stop, 'id'>>) => void;
  /** Removes the stop and demotes every cost referencing it to Unassigned, in one undo step. */
  removeStop: (id: string) => void;
  reorderStops: (orderedIds: string[]) => void;
  addExtraCurrency: (code: string) => void;
  removeExtraCurrency: (code: string) => void;

  // Exchange rate actions
  setExchangeRate: (currency: string, rate: number) => void;
  hydrateExchangeRates: (freshRates: Record<string, number>) => void;
  clearExchangeRateOverride: (currency: string) => void;

  // Snapshot and dirty state
  getSnapshot: () => TripSnapshot;
  loadSnapshot: (snapshot: TripSnapshot) => void;
  markClean: () => void;
  /** markClean that can be reverted: the token puts the previous clean baseline back (see restoreCleanBaseline). */
  markCleanForUndo: () => CleanBaselineToken;
  /**
   * Restores the baseline a markCleanForUndo replaced and recomputes isDirty against it. Refused
   * (false) once anything else moved the baseline (another save, load, new trip), so it never
   * marks a different trip's state dirty or clean.
   */
  restoreCleanBaseline: (token: CleanBaselineToken) => boolean;

  // Reset
  resetTrip: () => void;
}

const nextColorIndex = (couples: Couple[]): number => {
  const used = new Set(couples.map(c => c.colorIndex));
  for (let i = 1; i <= 5; i++) {
    if (!used.has(i)) return i;
  }
  return ((couples.length) % 5) + 1;
};

function getNewTripDefaults() {
  const { preferredCurrency, preferredRegion } = useSettingsStore.getState();
  const region = preferredRegion ?? REGION_LIST.find((candidate) => getAvailableCurrencies(candidate).includes(preferredCurrency)) ?? 'Europe';
  const targetCurrency = getAvailableCurrencies(region).includes(preferredCurrency)
    ? preferredCurrency
    : getDefaultCurrency(region);
  return { region, targetCurrency };
}

const initialState = {
  tripId: generateTripId(),
  tripName: 'My Trip',
  globalMarkup: 66,
  couples: [] as Couple[],
  nonPayingTravellers: [] as NonPayingTraveller[],
  costs: [] as CostEntry[],
  stops: [] as Stop[],
  extraCurrencies: [] as string[],
  exchangeRates: [] as ExchangeRate[],
  tripIdentityRevision: 0,
  ...getNewTripDefaults(),
  tripStartDate: '',
  tripEndDate: '',
  dateDraftError: '',
  isDirty: false,
  canUndo: false,
  canRedo: false,
};

type HistorySnapshot = Pick<TripStore, 'tripId' | 'tripName' | 'globalMarkup' | 'couples' | 'nonPayingTravellers' | 'costs' | 'stops' | 'extraCurrencies' | 'exchangeRates' | 'region' | 'targetCurrency' | 'tripStartDate' | 'tripEndDate'>;
const HISTORY_LIMIT = 100;
let past: HistorySnapshot[] = [];
let future: HistorySnapshot[] = [];
let baseline: HistorySnapshot | null = null;
let historyReady = false;
let applyingHistory = false;
let suppressHistory = false;
/** Opaque handle returned by markCleanForUndo. */
export interface CleanBaselineToken {
  readonly previous: HistorySnapshot | null;
  readonly marked: HistorySnapshot;
}
function snapshotOf(state: HistorySnapshot): HistorySnapshot {
  // Zustand actions replace arrays/objects instead of mutating them, so retaining
  // these references gives us cheap snapshots with structural sharing.
  return { tripId: state.tripId, tripName: state.tripName, globalMarkup: state.globalMarkup, couples: state.couples, nonPayingTravellers: state.nonPayingTravellers, costs: state.costs, stops: state.stops, extraCurrencies: state.extraCurrencies, exchangeRates: state.exchangeRates, region: state.region, targetCurrency: state.targetCurrency, tripStartDate: state.tripStartDate, tripEndDate: state.tripEndDate };
}
function sameOverrides(a: ExchangeRate[], b: ExchangeRate[]): boolean {
  const left = a.filter((rate) => rate.isOverridden);
  const right = b.filter((rate) => rate.isOverridden);
  return left.length === right.length && left.every((rate, index) => {
    const other = right[index];
    return !!other && rate.currency === other.currency && rate.rateToUSD === other.rateToUSD;
  });
}
function same(a: HistorySnapshot, b: HistorySnapshot): boolean {
  return a.tripId === b.tripId && a.tripName === b.tripName && a.globalMarkup === b.globalMarkup &&
    sameArray(a.couples, b.couples) && sameArray(a.nonPayingTravellers, b.nonPayingTravellers) && sameArray(a.costs, b.costs) && sameArray(a.stops, b.stops) && sameArray(a.extraCurrencies, b.extraCurrencies) &&
    (a.exchangeRates === b.exchangeRates || sameOverrides(a.exchangeRates, b.exchangeRates)) &&
    a.region === b.region && a.targetCurrency === b.targetCurrency && a.tripStartDate === b.tripStartDate && a.tripEndDate === b.tripEndDate;
}
function sameArray<T>(a: T[], b: T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return item === other || JSON.stringify(item) === JSON.stringify(other);
  });
}
function restoreRates(current: ExchangeRate[], snapshot: ExchangeRate[]): ExchangeRate[] {
  const byCurrency = new Map<string, ExchangeRate>();
  for (const rate of snapshot) if (!rate.isOverridden) byCurrency.set(rate.currency, rate);
  for (const rate of current) if (!rate.isOverridden) byCurrency.set(rate.currency, rate);
  for (const rate of snapshot) if (rate.isOverridden) byCurrency.set(rate.currency, rate);
  return [...byCurrency.values()];
}

export const useTripStore = create<TripStore>()(
  persist(
    (set, get) => ({
      ...initialState,
      undo: () => {
        if (!past.length) return;
        const current = snapshotOf(get());
        const previous = past.pop()!;
        future.push(current);
        applyingHistory = true; set({ ...previous, dateDraftError: '', exchangeRates: restoreRates(get().exchangeRates, previous.exchangeRates), canUndo: past.length > 0, canRedo: true, isDirty: !baseline || !same(previous, baseline) }); applyingHistory = false;
      },
      redo: () => {
        if (!future.length) return;
        const current = snapshotOf(get());
        const next = future.pop()!;
        past.push(current);
        applyingHistory = true; set({ ...next, dateDraftError: '', exchangeRates: restoreRates(get().exchangeRates, next.exchangeRates), canUndo: true, canRedo: future.length > 0, isDirty: !baseline || !same(next, baseline) }); applyingHistory = false;
      },

      setTripId: (tripId) => {
        const normalized = tripId.trim();
        if (normalized === get().tripId) {
          return;
        }
        if (!/^\d{6}$/.test(normalized)) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('invalidTripIdTitle'),
            message: i18n.t('invalidTripIdMessage'),
          });
          return;
        }

        if (hasDuplicateSavedTripId(normalized)) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('duplicateTripIdTitle'),
            message: i18n.t('duplicateTripIdMessage', { id: normalized }),
          });
          return;
        }

        set({ tripId: normalized, tripIdentityRevision: get().tripIdentityRevision + 1, isDirty: true });
      },

      setTripName: (name) => set({ tripName: name.slice(0, MAX_TRIP_NAME_LENGTH), isDirty: true }),
      setGlobalMarkup: (markup) => set({ globalMarkup: markup, isDirty: true }),
      setRegion: (region) => set({ region, isDirty: true }),
      setTripDates: (tripStartDate, tripEndDate) => {
        if ((tripStartDate && !isValidDateOnly(tripStartDate)) || (tripEndDate && !isValidDateOnly(tripEndDate)) || (tripEndDate && (!tripStartDate || tripEndDate < tripStartDate))) {
          useToastStore.getState().pushToast({ type: 'warning', title: i18n.t('invalidTripDatesTitle'), message: i18n.t('invalidTripDatesMessage') });
          return;
        }
        set({ tripStartDate, tripEndDate, isDirty: true });
      },
      setDateDraftError: (dateDraftError) => set({ dateDraftError }),
      setTargetCurrency: (currency) => set({ targetCurrency: currency, isDirty: true }),

      addCouple: (name) => {
        const id = generateId();
        if (get().couples.length >= MAX_GROUPS) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('groupLimitTitle'),
            message: i18n.t('groupLimitMessage'),
          });
          return id;
        }
        set((state) => {
          const num = state.couples.length + 1;
          const newCouple: Couple = {
            id,
            name: name?.trim() ? name.trim().slice(0, MAX_GROUP_NAME_LENGTH) : `Group ${num}`,
            colorIndex: nextColorIndex(state.couples),
            iconIndex: 1,
            sortOrder: state.couples.length,
          };
          return { couples: [...state.couples, newCouple], isDirty: true };
        });
        return id;
      },

      removeCouple: (id) =>
        set((state) => ({
          couples: state.couples.filter((c) => c.id !== id),
          nonPayingTravellers: state.nonPayingTravellers.filter((t) => t.coupleId !== id),
          costs: state.costs.map((cost) => {
            if (cost.splitType === 'individual' && cost.assignedCoupleIds.includes(id)) {
              return { ...cost, assignedCoupleIds: [] };
            }
            if (cost.splitType === 'subset') {
              return {
                ...cost,
                assignedCoupleIds: cost.assignedCoupleIds.filter((cid) => cid !== id),
              };
            }
            return cost;
          }),
          isDirty: true,
        })),

      renameCouple: (id, name) =>
        set((state) => ({
          couples: state.couples.map((c) => (c.id === id ? { ...c, name: name.slice(0, MAX_GROUP_NAME_LENGTH) } : c)),
          isDirty: true,
        })),

      reorderCouples: (orderedIds) =>
        set((state) => {
          const coupleMap = new Map(state.couples.map((c) => [c.id, c]));
          const reordered = orderedIds
            .map((id, i) => {
              const couple = coupleMap.get(id);
              return couple ? { ...couple, sortOrder: i } : null;
            })
            .filter((c): c is Couple => c !== null);
          return { couples: reordered, isDirty: true };
        }),

      updateCoupleIcon: (id, iconIndex) =>
        set((state) => ({
          couples: state.couples.map((c) => (c.id === id ? { ...c, iconIndex } : c)),
          isDirty: true,
        })),

      updateCoupleColor: (id, colorIndex) =>
        set((state) => ({
          couples: state.couples.map((c) => (c.id === id ? { ...c, colorIndex } : c)),
          isDirty: true,
        })),

      addNonPayingTraveller: (coupleId) => {
        const kidsForGroup = get().nonPayingTravellers.filter((t) => t.coupleId === coupleId).length;
        if (kidsForGroup >= MAX_KIDS_PER_GROUP) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('childLimitTitle'),
            message: i18n.t('childLimitMessage'),
          });
          return;
        }
        set((state) => {
          const num = state.nonPayingTravellers.length + 1;
          const traveller: NonPayingTraveller = {
            id: generateId(),
            label: `Child ${num}`,
            coupleId,
          };
          return { nonPayingTravellers: [...state.nonPayingTravellers, traveller], isDirty: true };
        });
      },

      removeNonPayingTraveller: (id) =>
        set((state) => ({
          nonPayingTravellers: state.nonPayingTravellers.filter((t) => t.id !== id),
          isDirty: true,
        })),

      addCost: (cost) => {
        if (get().costs.length >= MAX_COST_ENTRIES) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('costLimitTitle'),
            message: i18n.t('costLimitMessage'),
          });
          return;
        }
        set((state) => {
          const newCost: CostEntry = {
            ...cost,
            name: cost.name.slice(0, MAX_COST_NAME_LENGTH),
            id: generateId(),
            sortOrder: state.costs.length,
          };
          const [validated = newCost] = normalizeCostLinks([newCost], state.stops);
          return { costs: [...state.costs, validated], isDirty: true };
        });
      },

      duplicateCost: (id) => {
        if (get().costs.length >= MAX_COST_ENTRIES) {
          useToastStore.getState().pushToast({
            type: 'warning',
            title: i18n.t('costLimitTitle'),
            message: i18n.t('costLimitMessage'),
          });
          return;
        }
        set((state) => {
          const orderedCosts = [...state.costs].sort((a, b) => a.sortOrder - b.sortOrder);
          const sourceIndex = orderedCosts.findIndex((cost) => cost.id === id);
          if (sourceIndex === -1) {
            return state;
          }

          const source = orderedCosts[sourceIndex]!;
          const duplicate: CostEntry = {
            ...source,
            id: generateId(),
            assignedCoupleIds: [...source.assignedCoupleIds],
          };
          orderedCosts.splice(sourceIndex + 1, 0, duplicate);

          return {
            costs: orderedCosts.map((cost, sortOrder) => ({ ...cost, sortOrder })),
            isDirty: true,
          };
        });
      },

      editCost: (id, updates) =>
        set((state) => {
          const touchesLinks = 'location' in updates || 'date' in updates;
          return {
            costs: state.costs.map((c) => {
              if (c.id !== id) return c;
              const next: CostEntry = {
                ...c,
                ...updates,
                ...(updates.name !== undefined ? { name: updates.name.slice(0, MAX_COST_NAME_LENGTH) } : {}),
              };
              // An explicit undefined (or a dangling/invalid value) removes the key instead of storing it.
              return touchesLinks ? normalizeCostLinks([next], state.stops)[0]! : next;
            }),
            isDirty: true,
          };
        }),

      deleteCost: (id) =>
        set((state) => ({
          costs: state.costs.filter((c) => c.id !== id),
          isDirty: true,
        })),

      deleteCosts: (costIds) => {
        if (costIds.length === 0) {
          return;
        }

        const costIdSet = new Set(costIds);
        set((state) => ({
          costs: state.costs.filter((c) => !costIdSet.has(c.id)),
          isDirty: true,
        }));
      },

      reorderCosts: (orderedIds) =>
        set((state) => {
          const costMap = new Map(state.costs.map((c) => [c.id, c]));
          const reordered = orderedIds
            .map((id, i) => {
              const cost = costMap.get(id);
              return cost ? { ...cost, sortOrder: i } : null;
            })
            .filter((c): c is CostEntry => c !== null);
          return { costs: reordered, isDirty: true };
        }),

      bulkSetLocation: (costIds, location) => {
        const ids = new Set(costIds);
        let next: CostLocation | undefined;
        if (location !== undefined) {
          // Validate/canonicalize through the same rules as persisted data; dangling targets are ignored.
          next = normalizeLocation(location, get().stops);
          if (!next) return;
        }
        set((state) => {
          let changed = false;
          const costs = state.costs.map((cost) => {
            if (!ids.has(cost.id) || isSameLocation(cost.location, next)) return cost;
            changed = true;
            if (!next) {
              const { location: removed, ...rest } = cost;
              void removed;
              return rest;
            }
            return { ...cost, location: { ...next } };
          });
          // Nothing to change: keep the state identical so there is no undo step or unsaved flag.
          return changed ? { costs, isDirty: true } : state;
        });
      },

      addStop: (stop) => {
        if (get().stops.length >= MAX_STOPS) return null;
        const id = generateId();
        const [normalized] = normalizeStops([{ ...stop, id }]);
        if (!normalized) return null;
        set((state) => ({ stops: [...state.stops, normalized], isDirty: true }));
        return id;
      },

      updateStop: (id, updates) => {
        const existing = get().stops.find((stop) => stop.id === id);
        if (!existing) return;
        const [normalized] = normalizeStops([{ ...existing, ...updates, id }]);
        if (!normalized) return; // empty label: keep the stop as is
        set((state) => ({
          stops: state.stops.map((stop) => (stop.id === id ? normalized : stop)),
          isDirty: true,
        }));
      },

      removeStop: (id) =>
        set((state) => {
          if (!state.stops.some((stop) => stop.id === id)) return state;
          const stops = state.stops.filter((stop) => stop.id !== id);
          return { stops, costs: normalizeCostLinks(state.costs, stops), isDirty: true };
        }),

      reorderStops: (orderedIds) =>
        set((state) => {
          const stopMap = new Map(state.stops.map((stop) => [stop.id, stop]));
          const reordered: Stop[] = [];
          for (const stopId of orderedIds) {
            const stop = stopMap.get(stopId);
            if (stop) {
              reordered.push(stop);
              stopMap.delete(stopId);
            }
          }
          // Never drop stops: any not named keep their relative order at the end.
          for (const stop of state.stops) if (stopMap.has(stop.id)) reordered.push(stop);
          return { stops: reordered, isDirty: true };
        }),

      addExtraCurrency: (code) => {
        const [normalized] = normalizeExtraCurrencies([code]);
        if (!normalized || get().extraCurrencies.includes(normalized)) return;
        set((state) => ({
          extraCurrencies: normalizeExtraCurrencies([...state.extraCurrencies, normalized]),
          isDirty: true,
        }));
      },

      removeExtraCurrency: (code) => {
        const normalized = code.toUpperCase();
        const state = get();
        if (!state.extraCurrencies.some((currency) => currency.toUpperCase() === normalized)) return;
        if (state.costs.some((cost) => cost.currency.toUpperCase() === normalized) ||
            state.targetCurrency.toUpperCase() === normalized) return;
        set((current) => ({
          extraCurrencies: current.extraCurrencies.filter((currency) => currency.toUpperCase() !== normalized),
          isDirty: true,
        }));
      },

      bulkSetCurrency: (costIds, currency) =>
        set((state) => ({
          costs: state.costs.map((c) =>
            costIds.includes(c.id) ? { ...c, currency } : c
          ),
          isDirty: true,
        })),

      setExchangeRate: (currency, rateToUSD) =>
        set((state) => {
          const existing = state.exchangeRates.find((r) => r.currency === currency);
          if (existing) {
            return {
              exchangeRates: state.exchangeRates.map((r) =>
                r.currency === currency ? { ...r, rateToUSD, isOverridden: true } : r
              ),
              isDirty: true,
            };
          }
          return {
            exchangeRates: [...state.exchangeRates, { currency, rateToUSD, isOverridden: true }],
            isDirty: true,
          };
        }),

      hydrateExchangeRates: (freshRates) => {
        suppressHistory = true;
        set((state) => {
          const newRates = [...state.exchangeRates];
          for (const [currency, rate] of Object.entries(freshRates)) {
            if (currency === 'USD') continue;
            const existingIdx = newRates.findIndex((r) => r.currency === currency);
            if (existingIdx >= 0) {
              const entry = newRates[existingIdx]!;
              if (!entry.isOverridden) {
                newRates[existingIdx] = { ...entry, rateToUSD: 1 / rate };
              }
            } else {
              newRates.push({ currency, rateToUSD: 1 / rate, isOverridden: false });
            }
          }
          return { exchangeRates: newRates };
        });
        suppressHistory = false;
      },

      clearExchangeRateOverride: (currency) =>
        set((state) => ({
          exchangeRates: state.exchangeRates.map((r) =>
            r.currency === currency ? { ...r, isOverridden: false } : r
          ),
          isDirty: true,
        })),

      getSnapshot: () => {
        const state = get();
        return {
          tripId: state.tripId,
          tripName: state.tripName,
          globalMarkup: state.globalMarkup,
          couples: state.couples,
          nonPayingTravellers: state.nonPayingTravellers,
          costs: state.costs,
          stops: state.stops,
          extraCurrencies: state.extraCurrencies,
          exchangeRates: state.exchangeRates,
          region: state.region,
          targetCurrency: state.targetCurrency,
          tripStartDate: state.tripStartDate,
          tripEndDate: state.tripEndDate,
        };
      },

      loadSnapshot: (snapshot) => {
        if (get().dateDraftError) useToastStore.getState().pushToast({ type: 'warning', title: i18n.t('tripDateDraftDiscarded'), message: i18n.t('loadingTripReplacedDateDraft') });
        const sanitizedSnapshot = { ...snapshot, ...normalizeTripDates(snapshot.tripStartDate, snapshot.tripEndDate) } as TripSnapshot & { theme?: unknown };
        delete sanitizedSnapshot.theme;
        // Always replace stops/costs with normalized values so a stale route never carries over.
        const stops = normalizeStops(snapshot.stops);
        const extraCurrencies = normalizeExtraCurrencies(snapshot.extraCurrencies);
        const costs = normalizeCostLinks(Array.isArray(snapshot.costs) ? snapshot.costs : [], stops);
        sanitizedSnapshot.costs = costs;
        sanitizedSnapshot.stops = stops;
        sanitizedSnapshot.extraCurrencies = extraCurrencies;
        past = []; future = [];
        suppressHistory = true;
        set({
          ...sanitizedSnapshot,
          stops,
          extraCurrencies,
          costs,
          dateDraftError: '',
          tripIdentityRevision: get().tripIdentityRevision + 1,
          isDirty: false,
        });
        suppressHistory = false;
        past = []; future = []; baseline = snapshotOf({ ...sanitizedSnapshot, stops, extraCurrencies, costs, tripStartDate: sanitizedSnapshot.tripStartDate ?? '', tripEndDate: sanitizedSnapshot.tripEndDate ?? '' }); historyReady = true;
        set({ canUndo: false, canRedo: false });
      },

      markClean: () => { baseline = snapshotOf(get()); historyReady = true; set({ isDirty: false }); },

      markCleanForUndo: () => {
        const previous = baseline;
        get().markClean();
        return { previous, marked: baseline! };
      },

      restoreCleanBaseline: (token) => {
        if (baseline !== token.marked) return false;
        // A missing earlier baseline means nothing was known clean, so the trip reads as dirty.
        baseline = token.previous;
        set({ isDirty: !baseline || !same(snapshotOf(get()), baseline) });
        return true;
      },

      resetTrip: () => {
        if (get().dateDraftError) useToastStore.getState().pushToast({ type: 'warning', title: i18n.t('tripDateDraftDiscarded'), message: i18n.t('newTripClearedDateDraft') });
        past = []; future = []; baseline = null; historyReady = true; suppressHistory = true;
        set({
          ...initialState,
          ...getNewTripDefaults(),
          tripId: generateTripId(),
          tripIdentityRevision: get().tripIdentityRevision + 1,
          isDirty: false,
          canUndo: false, canRedo: false,
        });
        baseline = snapshotOf(get());
        suppressHistory = false;
      },
    }),
    {
      name: 'travel-toolkit-trip-data',
      merge: (persistedState, currentState) => {
        const persisted = persistedState && typeof persistedState === 'object'
          ? { ...persistedState as Record<string, unknown> }
          : {};
        const hadLegacyTheme = Object.prototype.hasOwnProperty.call(persisted, 'theme');
        delete persisted.theme;
        const stops = normalizeStops(persisted.stops);
        const extraCurrencies = normalizeExtraCurrencies(persisted.extraCurrencies);
        const costs = Array.isArray(persisted.costs)
          ? normalizeCostLinks(persisted.costs as CostEntry[], stops)
          : currentState.costs;
        return {
          ...currentState,
          ...persisted,
          stops,
          extraCurrencies,
          costs,
          ...normalizeTripDates(persisted.tripStartDate, persisted.tripEndDate),
          ...(hadLegacyTheme ? { isDirty: false } : {}),
        } as TripStore;
      },
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.error('Unable to hydrate trip data.', error);
          return;
        }
        state?.markClean();
      },
      partialize: (state) => ({
        tripId: state.tripId,
        tripName: state.tripName,
        globalMarkup: state.globalMarkup,
        couples: state.couples,
        nonPayingTravellers: state.nonPayingTravellers,
        costs: state.costs,
        stops: state.stops,
        extraCurrencies: state.extraCurrencies,
        exchangeRates: state.exchangeRates,
        region: state.region,
        targetCurrency: state.targetCurrency,
        tripStartDate: state.tripStartDate,
        tripEndDate: state.tripEndDate,
      }),
    }
  )
);

useTripStore.subscribe((state, previous) => {
  if (applyingHistory || suppressHistory) return;
  if (!historyReady) { baseline ??= snapshotOf(previous); historyReady = true; }
  const didChange = !same(snapshotOf(state), snapshotOf(previous));
  if (didChange && state !== previous) {
    past.push(snapshotOf(previous));
    if (past.length > HISTORY_LIMIT) past.shift();
    future = [];
    baseline ??= snapshotOf(previous);
  }
  const expectedDirty = !baseline || !same(snapshotOf(state), baseline);
  if ((didChange && (!state.canUndo || state.canRedo)) || state.isDirty !== expectedDirty) {
    useTripStore.setState({ ...(didChange ? { canUndo: past.length > 0, canRedo: false } : {}), isDirty: expectedDirty });
  }
});
