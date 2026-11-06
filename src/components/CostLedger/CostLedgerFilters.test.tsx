/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import type { DragEndEvent } from '@dnd-kit/core';
import CostLedger from '@/components/CostLedger';
import { useTripStore } from '@/store/tripStore';
import type { CostEntry } from '@/store/types';

// These tests render the full ledger/summary and are slow on a loaded machine: allow more than the 5s default.
vi.setConfig({ testTimeout: 30_000 });

let lastDragEnd: ((event: DragEndEvent) => void) | undefined;

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children, onDragEnd }: { children: React.ReactNode; onDragEnd: (event: DragEndEvent) => void }) => {
    lastDragEnd = onDragEnd;
    return <>{children}</>;
  },
  closestCenter: vi.fn(),
  KeyboardSensor: vi.fn(),
  PointerSensor: vi.fn(),
  useSensor: vi.fn(() => ({})),
  useSensors: vi.fn(() => []),
}));

vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  sortableKeyboardCoordinates: vi.fn(),
  verticalListSortingStrategy: vi.fn(),
  useSortable: vi.fn(() => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => undefined,
    transform: null,
    transition: undefined,
    isDragging: false,
  })),
}));

vi.mock('@dnd-kit/modifiers', () => ({ restrictToVerticalAxis: vi.fn() }));

const store = () => useTripStore.getState();

function addCost(name: string, extra: Partial<CostEntry> = {}): string {
  store().addCost({ name, currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null, ...extra });
  return store().costs[store().costs.length - 1]!.id;
}

function pick(comboName: string, optionName: string) {
  fireEvent.click(screen.getByRole('combobox', { name: comboName }));
  fireEvent.click(screen.getByRole('option', { name: optionName }));
}

let paris: string;
let rome: string;
let ids: { a: string; b: string; c: string; d: string };

beforeEach(() => {
  store().resetTrip();
  paris = store().addStop({ label: 'Paris' })!;
  rome = store().addStop({ label: 'Rome' })!;
  ids = {
    a: addCost('Hotel Paris', { location: { kind: 'stop', stopId: paris }, type: 'accommodation' }),
    b: addCost('Dinner Rome', { location: { kind: 'stop', stopId: rome }, type: 'food' }),
    c: addCost('Train', { location: { kind: 'leg', fromStopId: paris, toStopId: rome }, type: 'trains' }),
    d: addCost('Misc'),
  };
  lastDragEnd = undefined;
});

const rowNames = () => screen.queryAllByRole('checkbox').map((box) => box.getAttribute('aria-label'));

describe('CostLedger filters', () => {
  it('filters by location, shows n of m, and combines with type', () => {
    render(<CostLedger />);
    expect(rowNames()).toHaveLength(4);

    pick('Location', 'Paris');
    expect(screen.getByText('1 of 4 entries')).toBeInTheDocument();
    expect(screen.getByLabelText('Select Hotel Paris')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select Dinner Rome')).not.toBeInTheDocument();

    pick('Location', 'Travel (legs)');
    expect(screen.getByLabelText('Select Train')).toBeInTheDocument();
    expect(rowNames()).toHaveLength(1);

    pick('Location', 'Unassigned');
    expect(screen.getByLabelText('Select Misc')).toBeInTheDocument();

    pick('Location', 'All locations');
    pick('Type', 'Food');
    expect(screen.getByLabelText('Select Dinner Rome')).toBeInTheDocument();
    expect(rowNames()).toHaveLength(1);

    pick('Location', 'Paris');
    expect(screen.getByTestId('ledger-filtered-empty-state')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    expect(rowNames()).toHaveLength(4);
  });

  it('clears the selection when a filter changes', () => {
    render(<CostLedger />);
    fireEvent.click(screen.getByLabelText('Select Misc'));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    pick('Type', 'No type');
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
  });

  it('disables dragging and never reorders a partial list while filtered', () => {
    render(<CostLedger />);
    const before = store().costs.map((c) => c.id);
    pick('Location', 'Paris');
    expect(screen.getByLabelText('Reorder Hotel Paris')).toHaveAttribute('aria-disabled', 'true');
    act(() => lastDragEnd?.({ active: { id: ids.a }, over: { id: ids.b } } as unknown as DragEndEvent));
    expect(store().costs.map((c) => c.id)).toEqual(before);
    expect(store().costs).toHaveLength(4);
  });

  it('bulk Where affects only selected visible costs in one undo step and remembers the choice', () => {
    render(<CostLedger />);
    pick('Type', 'Food');
    // Select a visible cost, then hide it and select nothing else: hidden costs are never touched.
    fireEvent.click(screen.getByLabelText('Select Dinner Rome'));
    pick('Location', 'All locations');
    pick('Type', 'All types');
    fireEvent.click(screen.getByLabelText('Select Misc'));
    fireEvent.click(screen.getByLabelText('Select Train'));

    pick('Where:', 'Rome');
    fireEvent.click(screen.getByRole('button', { name: 'Apply location to selected costs' }));

    const byId = (id: string) => store().costs.find((c) => c.id === id)!;
    expect(byId(ids.d).location).toEqual({ kind: 'stop', stopId: rome });
    expect(byId(ids.c).location).toEqual({ kind: 'stop', stopId: rome });
    expect(byId(ids.a).location).toEqual({ kind: 'stop', stopId: paris });
    expect(byId(ids.b).location).toEqual({ kind: 'stop', stopId: rome });
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    act(() => store().undo());
    expect(byId(ids.d).location).toBeUndefined();
    expect(byId(ids.c).location).toEqual({ kind: 'leg', fromStopId: paris, toStopId: rome });
  });

  it('bulk delete while filtered removes only selected visible costs; duplicate keeps the others', () => {
    render(<CostLedger />);
    pick('Location', 'Paris');
    fireEvent.click(screen.getByLabelText('Select Hotel Paris'));
    fireEvent.click(screen.getByRole('button', { name: /Delete Selected/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Delete Selected/i }));
    expect(store().costs.map((c) => c.id).sort()).toEqual([ids.b, ids.c, ids.d].sort());

    pick('Location', 'Rome');
    fireEvent.click(screen.getByRole('button', { name: /Duplicate/i }));
    expect(store().costs).toHaveLength(4);
    expect(store().costs.some((c) => c.id === ids.c)).toBe(true);
    expect(store().costs.some((c) => c.id === ids.d)).toBe(true);
  });

  it('falls back to All when the filtered stop is deleted, and resets on trip change', () => {
    render(<CostLedger />);
    pick('Location', 'Rome');
    expect(screen.getByText('1 of 4 entries')).toBeInTheDocument();
    act(() => store().removeStop(rome));
    expect(screen.queryByText(/of 4 entries/)).not.toBeInTheDocument();
    expect(rowNames()).toHaveLength(4);

    pick('Type', 'Food');
    expect(screen.getByText('1 of 4 entries')).toBeInTheDocument();
    act(() => store().resetTrip());
    expect(screen.queryByText(/ of /)).not.toBeInTheDocument();
  });

  it('only a deliberate location choice updates the default for new costs', () => {
    addCost('Other');
    render(<CostLedger />);
    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    pick('Where', 'Rome');
    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), { target: { value: 'Souvenir' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // Renaming another Unassigned cost must not reset the remembered Rome default.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Misc' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), { target: { value: 'Misc renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(store().costs.some((c) => c.name === 'Misc renamed')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Rome');
  }, 30000);

  it('deselects a selected cost that leaves the filter, so undo does not resurrect the selection', () => {
    addCost('Misc 2');
    render(<CostLedger />);
    pick('Location', 'Unassigned');
    fireEvent.click(screen.getByLabelText('Select Misc'));
    fireEvent.click(screen.getByLabelText('Select Misc 2'));
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Location and date for Misc:/ }));
    pick('Where', 'Paris');
    expect(screen.queryByLabelText('Select Misc')).not.toBeInTheDocument();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    act(() => store().undo());
    expect(screen.getByLabelText('Select Misc')).not.toBeChecked();
    expect(screen.getByLabelText('Select Misc 2')).toBeChecked();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete Selected/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Delete Selected/i }));
    expect(store().costs.map((c) => c.name)).not.toContain('Misc 2');
    expect(store().costs.map((c) => c.name)).toContain('Misc');
  });
});
