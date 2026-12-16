/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import Topbar from '@/components/Topbar';

vi.mock('@/components/SaveDataPanel/saveActions', () => ({
  saveActiveTripToSlot: vi.fn(),
}));

vi.mock('@/store/tripStore', () => ({
  useTripStore: vi.fn(),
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

vi.mock('@/components/Logo', () => ({
  default: () => <div data-testid="logo">Logo</div>,
}));

import { useTripStore } from '@/store/tripStore';
import { useSaveSlotStore } from '@/store/saveSlotStore';
import { useToastStore } from '@/store/toastStore';
import { useSettingsStore } from '@/store/settingsStore';
import { saveActiveTripToSlot } from '@/components/SaveDataPanel/saveActions';

const mockStoreState = {
  tripId: '123456',
  tripName: 'Spring Trip',
  setTripName: vi.fn(),
  globalMarkup: 66,
  setGlobalMarkup: vi.fn(),
  isDirty: false,
  getSnapshot: vi.fn(),
  resetTrip: vi.fn(),
};

const mockSaveStoreState = {
  slots: [null, null, null] as Array<{ tripId: string; data: unknown } | null>,
  labels: ['Slot 1', 'Slot 2', 'Slot 3'],
  saveToSlot: vi.fn(),
};

const mockToastStoreState = {
  pushToast: vi.fn(),
};

describe('Topbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.tripName = 'Spring Trip';
    mockStoreState.globalMarkup = 66;
    useSettingsStore.setState({ themePreference: 'light' });
    mockStoreState.isDirty = false;
    mockStoreState.getSnapshot.mockReturnValue({
      tripId: '123456',
      tripName: 'Spring Trip',
      globalMarkup: 66,
      couples: [],
      nonPayingTravellers: [],
      costs: [],
      exchangeRates: [],
      region: 'Europe',
      targetCurrency: 'USD',
    });
    vi.mocked(saveActiveTripToSlot).mockResolvedValue({ type: 'saved', slotIndex: 0 });

    mockSaveStoreState.slots = [null, null, null];
    mockSaveStoreState.saveToSlot.mockReturnValue({ ok: true, result: 'written' });
    mockToastStoreState.pushToast.mockReset();

    (useTripStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)
    );

    (useSaveSlotStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockSaveStoreState) => unknown) => selector(mockSaveStoreState),
    );

    (useToastStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockToastStoreState) => unknown) => selector(mockToastStoreState),
    );
  });

  it('FE-TOP-001 updates trip name via store action', () => {
    render(<Topbar />);

    fireEvent.change(screen.getByLabelText('Trip name'), {
      target: { value: 'Japan 2026' },
    });

    expect(mockStoreState.setTripName).toHaveBeenCalledWith('Japan 2026');
  });

  it('FE-TOP-002 shows and uses clear trip name button when focused', () => {
    render(<Topbar />);

    const tripInput = screen.getByLabelText('Trip name');
    fireEvent.focus(tripInput);

    const clearButton = screen.getByLabelText('Clear trip name');
    fireEvent.mouseDown(clearButton);

    expect(mockStoreState.setTripName).toHaveBeenCalledWith('');
  });

  it('FE-TOP-003 saves valid global markup on blur', () => {
    render(<Topbar />);

    fireEvent.click(screen.getByText('Markup'));

    const markupInput = screen.getByLabelText('Global markup percentage');
    fireEvent.change(markupInput, { target: { value: '42.5' } });
    fireEvent.blur(markupInput);

    expect(mockStoreState.setGlobalMarkup).toHaveBeenCalledWith(42.5);
  });

  it('FE-TOP-004 does not save invalid global markup', () => {
    render(<Topbar />);

    fireEvent.click(screen.getByText('Markup'));

    const markupInput = screen.getByLabelText('Global markup percentage');
    fireEvent.change(markupInput, { target: { value: '' } });
    fireEvent.blur(markupInput);

    expect(mockStoreState.setGlobalMarkup).not.toHaveBeenCalled();
  });

  it('FE-TOP-005 updates the site-wide theme preference', () => {
    render(<Topbar />);

    const systemRadio = screen.getByRole('radio', { name: 'System theme' });
    const lightRadio = screen.getByRole('radio', { name: 'Light theme' });
    const darkRadio = screen.getByRole('radio', { name: 'Dark theme' });
    fireEvent.click(systemRadio);
    expect(useSettingsStore.getState().themePreference).toBe('system');
    expect(systemRadio).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(darkRadio);

    expect(useSettingsStore.getState().themePreference).toBe('dark');
    expect(darkRadio).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(lightRadio);
    expect(useSettingsStore.getState().themePreference).toBe('light');
    expect(lightRadio).toHaveAttribute('aria-checked', 'true');
  });

  it('FE-TOP-006 opens reset modal and confirms reset', () => {
    render(<Topbar />);

    const saveSlotsButton = screen.getByRole('button', { name: 'Open save slots' });
    expect(saveSlotsButton).not.toHaveAttribute('title');
    fireEvent.focus(saveSlotsButton);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Save slots');

    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    expect(screen.getByText('Start a new trip?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete & Start Fresh' }));

    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('FE-TOP-007 cancels reset modal without resetting trip', () => {
    render(<Topbar />);

    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    expect(screen.queryByText('Start a new trip?')).not.toBeInTheDocument();
  });

  it('shows update-save action when a related slot exists', () => {
    mockSaveStoreState.slots = [
      {
        tripId: '123456',
        data: {
          ...mockStoreState.getSnapshot(),
          tripName: 'Older Version',
        },
      },
      null,
      null,
    ];

    render(<Topbar />);

    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));

    expect(screen.getByRole('button', { name: 'Update Save & Start Fresh' })).toBeInTheDocument();
  });

  it('waits for the coordinated save before resetting through the update-save action', async () => {
    const snapshot = mockStoreState.getSnapshot();
    mockSaveStoreState.slots = [
      {
        tripId: '123456',
        data: {
          ...snapshot,
          tripName: 'Older Version',
        },
      },
      null,
      null,
    ];

    render(<Topbar />);

    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update Save & Start Fresh' })); });

    expect(saveActiveTripToSlot).toHaveBeenCalledWith(0);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('retries a failed save-before-reset only while the original decision and trip remain active', async () => {
    const snapshot = mockStoreState.getSnapshot();
    mockSaveStoreState.slots = [{ tripId: '123456', data: { ...snapshot, tripName: 'Older Version' } }, null, null];
    vi.mocked(saveActiveTripToSlot).mockResolvedValueOnce({ type: 'failed', reason: 'io' }).mockResolvedValue({ type: 'saved', slotIndex: 0 });
    render(<Topbar />);
    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update Save & Start Fresh' })); });

    const failure = mockToastStoreState.pushToast.mock.calls.at(-1)![0];
    expect(failure).toMatchObject({ title: 'Could not save trip', action: { label: 'Retry' } });
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
    await act(async () => { failure.action!.onAction(); await Promise.resolve(); });
    expect(saveActiveTripToSlot).toHaveBeenCalledTimes(2);
    expect(mockStoreState.resetTrip).toHaveBeenCalledTimes(1);
  });

  it('does not reset after cancelling an in-flight save-before-reset and ignores a double click', async () => {
    const snapshot = mockStoreState.getSnapshot();
    mockSaveStoreState.slots = [{ tripId: '123456', data: { ...snapshot, tripName: 'Older Version' } }, null, null];
    let resolveSave!: (result: { type: 'saved'; slotIndex: number }) => void;
    vi.mocked(saveActiveTripToSlot).mockReturnValue(new Promise((resolve) => { resolveSave = resolve; }));
    render(<Topbar />);
    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    const save = screen.getByRole('button', { name: 'Update Save & Start Fresh' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(saveActiveTripToSlot).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => { resolveSave({ type: 'saved', slotIndex: 0 }); });
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
  });

  it('does not retry after cancelling save-before-reset', async () => {
    const snapshot = mockStoreState.getSnapshot();
    mockSaveStoreState.slots = [{ tripId: '123456', data: { ...snapshot, tripName: 'Older Version' } }, null, null];
    vi.mocked(saveActiveTripToSlot).mockResolvedValue({ type: 'failed', reason: 'io' });
    render(<Topbar />);
    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update Save & Start Fresh' })); });

    const retry = mockToastStoreState.pushToast.mock.calls.at(-1)![0].action!.onAction;
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    await act(async () => { retry(); await Promise.resolve(); });
    expect(saveActiveTripToSlot).toHaveBeenCalledTimes(1);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
  });

  it('does not retry save-before-reset with edits made after the failed attempt', async () => {
    const snapshot = mockStoreState.getSnapshot();
    mockSaveStoreState.slots = [{ tripId: '123456', data: { ...snapshot, tripName: 'Older Version' } }, null, null];
    vi.mocked(saveActiveTripToSlot).mockResolvedValue({ type: 'failed', reason: 'io' });
    render(<Topbar />);
    fireEvent.click(screen.getByRole('button', { name: /New Trip/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update Save & Start Fresh' })); });

    const retry = mockToastStoreState.pushToast.mock.calls.at(-1)![0].action!.onAction;
    mockStoreState.getSnapshot.mockReturnValue({ ...snapshot, tripName: 'Different work' });
    await act(async () => { retry(); await Promise.resolve(); });
    expect(saveActiveTripToSlot).toHaveBeenCalledTimes(1);
    expect(mockStoreState.resetTrip).not.toHaveBeenCalled();
  });
});
