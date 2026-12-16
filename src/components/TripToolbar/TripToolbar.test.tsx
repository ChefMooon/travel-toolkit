/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TripToolbar from '@/components/TripToolbar';
import { activateLanguage } from '@/i18n';
import { importWorkbook } from '@/lib/xlsx/importWorkbook';
import { useTripStore } from '@/store/tripStore';
import { useSaveSlotStore, type SaveResult } from '@/store/saveSlotStore';
import { useToastStore } from '@/store/toastStore';
import { recordPersistFailure } from '@/store/persist/durability';
import {
  SAVE_SLOT_SCHEMA_VERSION,
  type SaveSlot,
  type TripSnapshot,
} from '@/store/types';
import type { ExportableSnapshot } from '@/lib/xlsx/types';

vi.mock('@/store/tripStore', () => ({
  useTripStore: vi.fn(),
  captureTripSaveIntent: vi.fn(() => ({
    snapshot: activeSnapshot,
    serialized: JSON.stringify(activeSnapshot),
    identityRevision: 0,
    dateDraftError: '',
  })),
  isTripSaveIntentCurrent: vi.fn(() => true),
  completeTripSaveIntent: vi.fn(() => ({ id: 'clean-baseline' })),
}));

vi.mock('@/store/saveSlotStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/store/saveSlotStore')>();
  return {
    ...actual,
    useSaveSlotStore: vi.fn(),
  };
});

vi.mock('@/store/toastStore', () => ({
  useToastStore: vi.fn(),
}));

vi.mock('@/components/SaveDataPanel/saveActions', () => ({
  saveActiveTripToSlot: vi.fn(async (slotIndex: number) => {
    const result = await mockSaveStoreState.saveToSlot(slotIndex, activeSnapshot);
    return result.ok ? { type: 'saved', slotIndex } : { type: 'failed', reason: result.reason };
  }),
  quickSaveActiveTrip: vi.fn(async ({ notify = true }: { notify?: boolean } = {}) => {
    const slotIndex = mockSaveStoreState.slots.findIndex((slot) => slot?.tripId === activeSnapshot.tripId);
    if (slotIndex < 0) return { type: 'no-home' };
    const result = await mockSaveStoreState.saveToSlot(slotIndex, activeSnapshot);
    if (!result.ok) return { type: 'failed', reason: result.reason };
    mockStoreState.markCleanForUndo();
    if (notify) mockToastStoreState.pushToast({ type: 'success', title: 'Trip saved', message: `Saved to Slot ${slotIndex + 1}.`, action: { label: 'Undo', onAction: vi.fn() } });
    return { type: 'saved', slotIndex };
  }),
  editSaveSlot: vi.fn(async () => ({ ok: true, value: 'written' })),
  saveCopy: vi.fn(async () => ({ ok: true, tripId: '555555' })),
  undoSlotWrite: vi.fn(async () => true),
}));

vi.mock('@/lib/xlsx/importWorkbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/xlsx/importWorkbook')>();
  return {
    ...actual,
    importWorkbook: vi.fn(),
  };
});

const baseSnapshot: TripSnapshot = {
  tripId: '123456',
  tripName: 'Summer Trip',
  globalMarkup: 50,
  couples: [],
  nonPayingTravellers: [],
  costs: [],
  exchangeRates: [],
  region: 'Europe',
  targetCurrency: 'USD',
};

const savedSnapshot: TripSnapshot = {
  ...baseSnapshot,
  tripId: '654321',
  tripName: 'Saved Trip',
};

const importedSnapshot: ExportableSnapshot = {
  ...baseSnapshot,
  tripId: '333333',
  tripName: 'Imported Trip',
};

let activeSnapshot = baseSnapshot;

const mockStoreState = {
  tripId: baseSnapshot.tripId,
  setTripId: vi.fn(),
  tripName: baseSnapshot.tripName,
  setTripName: vi.fn(),
  globalMarkup: baseSnapshot.globalMarkup,
  setGlobalMarkup: vi.fn(),
  // Trip content read by useTripSaveStatus in the save panel.
  couples: baseSnapshot.couples,
  nonPayingTravellers: baseSnapshot.nonPayingTravellers,
  costs: baseSnapshot.costs,
  exchangeRates: baseSnapshot.exchangeRates,
  region: baseSnapshot.region,
  targetCurrency: baseSnapshot.targetCurrency,
  isDirty: false,
  dateDraftError: '',
  resetTrip: vi.fn(),
  getSnapshot: vi.fn(() => activeSnapshot),
  loadSnapshot: vi.fn<(snapshot: TripSnapshot) => void>(),
  markClean: vi.fn(),
  // Quick save marks clean through the undoable variant (its Undo restores the baseline).
  markCleanForUndo: vi.fn(),
  restoreCleanBaseline: vi.fn(() => true),
};
(useTripStore as unknown as { getState: () => typeof mockStoreState }).getState = () => mockStoreState;

const mockSaveStoreState: {
  slots: Array<SaveSlot | null>;
  labels: string[];
  saveToSlot: ReturnType<typeof vi.fn<(slotIndex: number, snapshot: TripSnapshot) => Promise<SaveResult>>>;
  verifySavedSlot: ReturnType<typeof vi.fn<() => Promise<{ ok: true; value: 'equal' | 'written' } | { ok: false; reason: 'blocked' | 'io' | 'conflict' | 'unavailable' }>>>;
  loadFromSlot: ReturnType<typeof vi.fn<(slotIndex: number) => TripSnapshot | null>>;
  clearSlot: ReturnType<typeof vi.fn<(slotIndex: number) => void>>;
  swapSlots: ReturnType<typeof vi.fn<(firstSlotIndex: number, secondSlotIndex: number) => void>>;
  renameSlot: ReturnType<typeof vi.fn<(slotIndex: number, label: string) => void>>;
} = {
  slots: [null, null, null],
  labels: ['Slot 1', 'Slot 2', 'Slot 3'],
  saveToSlot: vi.fn<(slotIndex: number, snapshot: TripSnapshot) => Promise<SaveResult>>(),
  verifySavedSlot: vi.fn<() => Promise<{ ok: true; value: 'equal' | 'written' } | { ok: false; reason: 'blocked' | 'io' | 'conflict' | 'unavailable' }>>(async () => ({ ok: true, value: 'equal' })),
  loadFromSlot: vi.fn<(slotIndex: number) => TripSnapshot | null>(),
  clearSlot: vi.fn<(slotIndex: number) => void>(),
  swapSlots: vi.fn<(firstSlotIndex: number, secondSlotIndex: number) => void>(),
  renameSlot: vi.fn<(slotIndex: number, label: string) => void>(),
};

const mockToastStoreState = {
  pushToast: vi.fn(),
};

function createSlot(snapshot: TripSnapshot, slotIndex: number): SaveSlot {
  return {
    id: `slot-${slotIndex}`, origin: 'local', sortOrder: slotIndex,
    slotIndex,
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
    label: `Slot ${slotIndex + 1}`,
    tripId: snapshot.tripId,
    tripName: snapshot.tripName,
    savedAt: new Date().toISOString(),
    coupleCount: snapshot.couples.length,
    costCount: snapshot.costs.length,
    targetCurrency: snapshot.targetCurrency,
    data: snapshot,
  };
}

function getCard(slotIndex: number) {
  const element = document.querySelector<HTMLElement>(`[data-slot-index="${slotIndex}"]`);
  if (!element) {
    throw new Error(`Could not find the slot ${slotIndex + 1} card`);
  }
  return within(element);
}

function getPanelHeader() {
  return within(document.querySelector<HTMLElement>('.save-panel-header')!);
}

function leavePickMode() {
  const banner = document.querySelector<HTMLElement>('.save-panel-banner--pick');
  if (!banner) throw new Error('The save panel is not in pick mode');
  fireEvent.click(within(banner).getByRole('button', { name: 'Cancel' }));
}

function startSaveAndNewTrip() {
  fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
  expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));
  expect(screen.queryByRole('dialog', { name: 'Start a new trip?' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
}

describe('TripToolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activeSnapshot = baseSnapshot;
    mockStoreState.tripId = baseSnapshot.tripId;
    mockStoreState.tripName = baseSnapshot.tripName;
    mockStoreState.globalMarkup = baseSnapshot.globalMarkup;
    mockStoreState.isDirty = false;
    mockStoreState.dateDraftError = '';
    mockStoreState.getSnapshot.mockImplementation(() => activeSnapshot);
    mockStoreState.loadSnapshot.mockImplementation((snapshot) => {
      activeSnapshot = snapshot;
      mockStoreState.tripId = snapshot.tripId;
      mockStoreState.tripName = snapshot.tripName;
    });

    mockSaveStoreState.slots = [null, null, null];
    mockSaveStoreState.labels = ['Slot 1', 'Slot 2', 'Slot 3'];
    mockSaveStoreState.saveToSlot.mockImplementation(async (slotIndex, snapshot) => {
      const duplicateIndex = mockSaveStoreState.slots.findIndex(
        (slot, index) => index !== slotIndex && slot?.tripId === snapshot.tripId
      );
      if (duplicateIndex >= 0) {
        mockToastStoreState.pushToast({
          type: 'warning',
          title: 'Duplicate trip ID',
          message: `Trip ID ${snapshot.tripId} is already saved.`,
        });
        return { ok: false, reason: 'validation' };
      }

      mockSaveStoreState.slots[slotIndex] = createSlot(snapshot, slotIndex);
      return { ok: true, value: 'written' };
    });
    mockSaveStoreState.loadFromSlot.mockImplementation(
      (slotIndex) => mockSaveStoreState.slots[slotIndex]?.data ?? null
    );
    mockSaveStoreState.clearSlot.mockReset();
    mockSaveStoreState.swapSlots.mockReset();
    mockSaveStoreState.renameSlot.mockReset();
    mockToastStoreState.pushToast.mockReset();

    (useTripStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)
    );
    Object.assign(useTripStore, { getState: () => mockStoreState });

    // The panel's save actions read the stores outside React.
    Object.assign(useSaveSlotStore, { getState: () => mockSaveStoreState });
    Object.assign(useToastStore, { getState: () => mockToastStoreState });
    Object.assign(useTripStore, { subscribe: () => () => {} });

    (useSaveSlotStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockSaveStoreState) => unknown) => selector(mockSaveStoreState)
    );
    (useToastStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockToastStoreState) => unknown) => selector(mockToastStoreState)
    );

    vi.mocked(importWorkbook).mockResolvedValue({ snapshot: importedSnapshot, warnings: [], droppedLinkCount: 0 });
  });

  it('shows translated trip controls in French', async () => {
    await act(async () => { await activateLanguage('fr-CA'); });
    try {
      render(<TripToolbar />);
      expect(screen.getByText('Nouveau voyage')).toBeInTheDocument();
      expect(screen.getByLabelText('ID du voyage')).toBeInTheDocument();
    } finally {
      await act(async () => { await activateLanguage('en'); });
    }
  });

  it('FE-TBR-001 renders trip name input pre-filled with tripName', () => {
    render(<TripToolbar />);

    expect(screen.getByLabelText('Trip name')).toHaveValue('Summer Trip');
  });

  it('renders an aria-hidden Trip Cost stamp inside the trip name pill', () => {
    render(<TripToolbar />);

    const pill = screen.getByLabelText('Trip name').closest('.trip-pill');
    expect(pill?.querySelector('[data-tool="trip"] .stamp-wrap[aria-hidden="true"]')).not.toBeNull();
  });

  it('FE-TBR-002 focusing trip name reveals clear button; clicking it calls setTripName with empty string', () => {
    render(<TripToolbar />);

    fireEvent.focus(screen.getByLabelText('Trip name'));

    const clearButton = screen.getByLabelText('Clear trip name');
    fireEvent.click(clearButton);

    expect(mockStoreState.setTripName).toHaveBeenCalledWith('');
  });

  it('FE-TBR-003 typing in the trip name input calls setTripName with the entered value', () => {
    render(<TripToolbar />);

    fireEvent.change(screen.getByLabelText('Trip name'), {
      target: { value: 'Autumn Adventure' },
    });

    expect(mockStoreState.setTripName).toHaveBeenCalledWith('Autumn Adventure');
  });

  it('FE-TBR-004 clicking markup toggle shows editing input pre-filled with globalMarkup', () => {
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: /Markup/i }));

    expect(screen.getByLabelText('Global markup percentage')).toHaveValue(50);
  });

  it('FE-TBR-005 blurring markup input with negative value does not call setGlobalMarkup', () => {
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: /Markup/i }));

    const markupInput = screen.getByLabelText('Global markup percentage');
    fireEvent.change(markupInput, { target: { value: '-10' } });
    fireEvent.blur(markupInput);

    expect(mockStoreState.setGlobalMarkup).not.toHaveBeenCalled();
  });

  it('keeps markup editing active while tabbing to and activating its step button', () => {
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: /Markup/i }));
    const input = screen.getByLabelText('Global markup percentage');
    const increase = screen.getByRole('button', { name: 'Increase Global markup percentage' });
    act(() => input.focus());
    fireEvent.blur(input, { relatedTarget: increase });
    expect(input).toBeInTheDocument();
    expect(mockStoreState.setGlobalMarkup).not.toHaveBeenCalled();
    act(() => increase.focus());
    fireEvent.keyDown(increase, { key: 'ArrowUp' });
    fireEvent.click(increase);
    expect(input).toHaveValue(50.1);
    expect(mockStoreState.setGlobalMarkup).not.toHaveBeenCalled();
    fireEvent.blur(increase, { relatedTarget: document.body });
    expect(mockStoreState.setGlobalMarkup).toHaveBeenCalledWith(50.1);
  });

  it('shows the saved slot when the current snapshot is saved, even if the dirty flag is set', () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    mockStoreState.isDirty = true;

    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByText(/This trip is saved in Slot 1/)).toBeInTheDocument();
    expect(screen.getByText(/There are no unsaved changes/)).toBeInTheDocument();
  });

  it('hides the redundant save action and labels the reset action when the trip is already saved', async () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);

    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByRole('button', { name: /^Start New Trip$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save & Start New Trip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Fresh Without Saving' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Start New Trip$/ }));

    await waitFor(() => expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1));
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
  });

  it('does not reset when the saved envelope disappears while the decision is open', async () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    localStorage.setItem('travel-toolkit-save-slots', 'saved');
    mockSaveStoreState.verifySavedSlot.mockImplementationOnce(async () => localStorage.getItem('travel-toolkit-save-slots') === null
      ? { ok: false, reason: 'io' } : { ok: true, value: 'equal' });
    localStorage.removeItem('travel-toolkit-save-slots');
    fireEvent.click(screen.getByRole('button', { name: /^Start New Trip$/ }));
    await waitFor(() => expect(mockSaveStoreState.verifySavedSlot).toHaveBeenCalledOnce());
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save & Start New Trip' })).toBeInTheDocument();
  });

  it('does not reset after cancelling while saved-slot verification waits for its lock', async () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    let release!: (result: { ok: true; value: 'equal' }) => void;
    mockSaveStoreState.verifySavedSlot.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start New Trip$/ }));
    await waitFor(() => expect(mockSaveStoreState.verifySavedSlot).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => { release({ ok: true, value: 'equal' }); });

    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Start a new trip?' })).not.toBeInTheDocument();
  });

  it('does not reset a saved trip while persistence durability is unsafe', () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    recordPersistFailure('saveSlots');
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start New Trip$/ }));
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockSaveStoreState.verifySavedSlot).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save & Start New Trip' })).toBeInTheDocument();
  });

  it('identifies the last saved slot when the active snapshot has changed', () => {
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    activeSnapshot = { ...baseSnapshot, tripName: 'Current Draft' };
    mockStoreState.isDirty = false;

    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByText(/This trip has unsaved changes/)).toBeInTheDocument();
    expect(screen.getByText(/last saved version is in Slot 1/)).toBeInTheDocument();
  });

  it('refreshes the save status each time the New Trip decision is opened', () => {
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByText(/This trip has not been saved to a slot/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    mockSaveStoreState.slots[0] = createSlot(baseSnapshot, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByText(/This trip is saved in Slot 1/)).toBeInTheDocument();
  });

  it('offers Save & Start New Trip for trips without a matching save and opens only the save manager', () => {
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));

    expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save & Start New Trip' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Fresh Without Saving' })).toBeInTheDocument();
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));

    expect(screen.queryByRole('dialog', { name: 'Start a new trip?' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    // No home slot: the panel opens straight into choosing one.
    expect(screen.getByText('Choose a slot for “Summer Trip”')).toBeInTheDocument();
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
  });

  it('starts fresh only after the explicit no-save confirmation', () => {
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Fresh Without Saving' }));

    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
  });

  it('warns before discarding an invalid date draft when starting fresh', () => {
    mockStoreState.dateDraftError = 'End date must be on or after the start date.';
    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Fresh Without Saving' }));
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(expect.objectContaining({
      type: 'warning', title: 'Trip dates need attention',
    }));
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('saves an empty slot before resetting and emits one contextual success notification', async () => {
    render(<TripToolbar />);
    startSaveAndNewTrip();

    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
    fireEvent.click(getCard(0).getByRole('button', { name: 'Save here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(0, baseSnapshot);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Save Data Slots' })).not.toBeInTheDocument();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith({
      type: 'success',
      title: 'Saved and started new trip',
      message: 'Your current trip was saved before starting a new one.',
    });
  });

  it('quick-saves an existing related save in its home slot before resetting, with one notification', async () => {
    mockSaveStoreState.slots[0] = createSlot(
      { ...baseSnapshot, tripName: 'Older Version' },
      0
    );

    render(<TripToolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    expect(screen.getByRole('button', { name: 'Save & Start New Trip' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update Save & Start Fresh' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));
    // A home slot: the panel opens to browse, where the home card's Save finishes the flow.
    expect(screen.queryByText(/Choose a slot for/)).not.toBeInTheDocument();
    fireEvent.click(getCard(0).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(0, baseSnapshot);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Saved and started new trip' })
    );
  });

  it('uses the manager overwrite confirmation before saving over another trip', async () => {
    mockSaveStoreState.slots[0] = createSlot(savedSnapshot, 0);

    render(<TripToolbar />);
    startSaveAndNewTrip();
    fireEvent.click(getPanelHeader().getByRole('button', { name: 'Save…' }));
    fireEvent.click(getCard(0).getByRole('button', { name: 'Overwrite…' }));

    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    const confirmation = screen.getByRole('dialog', { name: 'Overwrite slot data?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(0, baseSnapshot);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Saved and started new trip' })
    );
  });

  it('keeps the manager open and the current trip intact when an overwrite is cancelled', async () => {
    mockSaveStoreState.slots[0] = createSlot(savedSnapshot, 0);

    render(<TripToolbar />);
    startSaveAndNewTrip();
    fireEvent.click(getPanelHeader().getByRole('button', { name: 'Save…' }));
    fireEvent.click(getCard(0).getByRole('button', { name: 'Overwrite…' }));
    const confirmation = screen.getByRole('dialog', { name: 'Overwrite slot data?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));

    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    expect(mockToastStoreState.pushToast).not.toHaveBeenCalled();

    fireEvent.click(getCard(0).getByRole('button', { name: 'Overwrite…' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Overwrite slot data?' })).getByRole('button', {
        name: 'Confirm',
      })
    );
    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1));
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('does not reset when the store rejects the save', async () => {
    mockSaveStoreState.saveToSlot.mockImplementationOnce(async () => ({ ok: false, reason: 'io' }));

    render(<TripToolbar />);
    startSaveAndNewTrip();
    fireEvent.click(getCard(1).getByRole('button', { name: 'Save here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(1, baseSnapshot);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockStoreState.markClean).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    expect(mockToastStoreState.pushToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success' })
    );
  });

  it('returns to the New Trip decision on manager close and requires an explicit fresh choice to re-arm', async () => {
    render(<TripToolbar />);
    startSaveAndNewTrip();

    fireEvent.click(screen.getByRole('button', { name: 'Close save data panel' }));
    expect(screen.queryByRole('dialog', { name: 'Save Data Slots' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockSaveStoreState.saveToSlot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));
    fireEvent.click(getCard(0).getByRole('button', { name: 'Save here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('opens the panel to pick a slot from the main save button when the trip has no slot', async () => {
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Save to a slot…' }));

    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    expect(screen.getByText('Choose a slot for “Summer Trip”')).toBeInTheDocument();
    fireEvent.click(getCard(0).getByRole('button', { name: 'Save here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(0, baseSnapshot));
    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(0, baseSnapshot);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
  });

  it('opens the panel to browse from the chevron', () => {
    render(<TripToolbar />);
    const chevron = screen.getByRole('button', { name: 'Open save slots' });
    expect(chevron).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(chevron);

    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    expect(screen.queryByText(/Choose a slot for/)).not.toBeInTheDocument();
    expect(getCard(0).getByRole('button', { name: 'Save current trip here' })).toBeInTheDocument();
  });

  it('quick-saves to the home slot from the toolbar without opening the panel', async () => {
    mockSaveStoreState.slots[1] = createSlot({ ...baseSnapshot, tripName: 'Older Version' }, 1);
    render(<TripToolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Save to Slot 2' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(1, baseSnapshot));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledWith(1, baseSnapshot);
    expect(mockStoreState.markCleanForUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Trip saved', message: 'Saved to Slot 2.', action: expect.objectContaining({ label: 'Undo' }),
    }));
  });

  it('keeps ordinary Save Data Slots use save-only after closing and cancelling a New Trip flow', async () => {
    render(<TripToolbar />);

    startSaveAndNewTrip();
    fireEvent.click(screen.getByRole('button', { name: 'Close save data panel' }));
    expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open save slots' }));
    fireEvent.click(getCard(0).getByRole('button', { name: 'Save current trip here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Trip saved' })
    );
    expect(mockToastStoreState.pushToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Saved and started new trip' })
    );
  });

  // The mocked trip store is not reactive: edits are applied to both the state fields (read by the
  // save status) and the snapshot (read by the save actions).
  function editActiveTrip(tripName: string) {
    activeSnapshot = { ...activeSnapshot, tripName };
    mockStoreState.tripName = tripName;
  }

  it('keeps the manager open and cancels the continuation after loading another trip', async () => {
    mockSaveStoreState.slots[0] = createSlot(savedSnapshot, 0);

    render(<TripToolbar />);
    startSaveAndNewTrip();
    // The trip has no slot, so the panel opened to pick one: leave picking to reach Load.
    leavePickMode();
    fireEvent.click(getCard(0).getByRole('button', { name: 'Load' }));

    expect(mockStoreState.loadSnapshot).toHaveBeenCalledWith(savedSnapshot);
    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    mockToastStoreState.pushToast.mockClear();

    // The loaded trip lives in Slot 1: an edit, then a quick save from the header.
    editActiveTrip('Saved Trip, edited');
    fireEvent.click(getPanelHeader().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Trip saved' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close save data panel' }));
    expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
    editActiveTrip('Saved Trip, edited again');
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));
    fireEvent.click(getPanelHeader().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(2));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(2);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Saved and started new trip' })
    );
  });

  it('keeps the manager open and cancels the continuation after importing another trip', async () => {
    render(<TripToolbar />);
    startSaveAndNewTrip();

    const fileInput = document.querySelector('input[type="file"]');
    if (!(fileInput instanceof HTMLInputElement)) {
      throw new Error('Could not find the import file input');
    }
    fireEvent.change(fileInput, {
      target: {
        files: [new File(['workbook'], 'trip.xlsx', {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })],
      },
    });
    // Import is always confirmed (the exchange-rate mode is chosen there).
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Import trip from file?' })).getByRole('button', { name: 'Import' })
    );

    await waitFor(() => {
      expect(mockStoreState.loadSnapshot).toHaveBeenCalledWith({
        ...importedSnapshot,
      });
    });
    expect(screen.getByRole('dialog', { name: 'Save Data Slots' })).toBeInTheDocument();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Trip imported' }));
    mockToastStoreState.pushToast.mockClear();

    fireEvent.click(getCard(0).getByRole('button', { name: 'Save here' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(1));

    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Trip saved' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close save data panel' }));
    expect(screen.getByRole('dialog', { name: 'Start a new trip?' })).toBeInTheDocument();
    editActiveTrip('Imported Trip, edited');
    fireEvent.click(screen.getByRole('button', { name: 'Start new trip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & Start New Trip' }));
    fireEvent.click(getPanelHeader().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(2));

    expect(mockSaveStoreState.saveToSlot).toHaveBeenCalledTimes(2);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
    expect(mockToastStoreState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Saved and started new trip' })
    );
  });
});
