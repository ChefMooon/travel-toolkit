/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import CostLocationPicker from '@/components/CostLocationPicker';
import CostLedger from '@/components/CostLedger';
import { useTripStore } from '@/store/tripStore';
import type { CostLocation, Stop } from '@/store/types';

// These tests render the full ledger/summary and are slow on a loaded machine: allow more than the 5s default.
vi.setConfig({ testTimeout: 30_000 });

const stops: Stop[] = [
  { id: 'a', label: 'London', arriveDate: '2026-06-12', departDate: '2026-06-14' },
  { id: 'b', label: 'Paris', arriveDate: '2026-06-14', departDate: '2026-06-18' },
  { id: 'c', label: 'London' },
];

function Harness({ stops: harnessStops = stops, onState }: { stops?: Stop[]; onState?: (s: { location?: CostLocation; date?: string }) => void }) {
  const [location, setLocation] = useState<CostLocation | undefined>(undefined);
  const [date, setDate] = useState<string | undefined>(undefined);
  onState?.({ location, date });
  return (
    <CostLocationPicker id="t" stops={harnessStops} location={location} date={date} onLocationChange={setLocation} onDateChange={setDate} />
  );
}

const choose = (trigger: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: trigger }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const optionNames = () => screen.getAllByRole('option').map((o) => o.textContent);

describe('CostLocationPicker', () => {
  it('lists Unassigned, Whole trip, disambiguated stops, adjacent legs and Custom', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Where' }));
    expect(optionNames()).toEqual([
      'Unassigned',
      'Whole trip',
      'London (1)',
      'Paris',
      'London (3)',
      'London (1) → Paris',
      'Paris → London (3)',
      'Custom leg',
    ]);
  });

  it('sets whole trip, a stop and an adjacent leg', () => {
    let state: { location?: CostLocation; date?: string } = {};
    render(<Harness onState={(s) => { state = s; }} />);
    choose('Where', 'Whole trip');
    expect(state.location).toEqual({ kind: 'trip' });
    choose('Where', 'Paris');
    expect(state.location).toEqual({ kind: 'stop', stopId: 'b' });
    choose('Where', 'Paris → London (3)');
    expect(state.location).toEqual({ kind: 'leg', fromStopId: 'b', toStopId: 'c' });
    choose('Where', 'Unassigned');
    expect(state.location).toBeUndefined();
  });

  it('builds a custom leg between any two distinct stops and lists it afterwards', () => {
    let state: { location?: CostLocation; date?: string } = {};
    render(<Harness onState={(s) => { state = s; }} />);
    choose('Where', 'Custom leg');
    expect(state.location).toEqual({ kind: 'leg', fromStopId: 'a', toStopId: 'b' });
    // To cannot equal From, and From cannot equal To.
    fireEvent.click(screen.getByRole('combobox', { name: 'To' }));
    expect(optionNames()).toEqual(['Paris', 'London (3)']);
    fireEvent.click(screen.getByRole('option', { name: 'London (3)' }));
    expect(state.location).toEqual({ kind: 'leg', fromStopId: 'a', toStopId: 'c' });
    fireEvent.click(screen.getByRole('combobox', { name: 'From' }));
    expect(optionNames()).toEqual(['London (1)', 'Paris']);
    fireEvent.click(screen.getByRole('option', { name: 'Paris' }));
    expect(state.location).toEqual({ kind: 'leg', fromStopId: 'b', toStopId: 'c' });
    // Leaving Custom for a plain option hides From/To.
    choose('Where', 'Whole trip');
    expect(screen.queryByRole('combobox', { name: 'From' })).not.toBeInTheDocument();
  });

  it('keeps a non-adjacent leg already on the cost as an option', () => {
    render(
      <CostLocationPicker
        id="t"
        stops={stops}
        location={{ kind: 'leg', fromStopId: 'a', toStopId: 'c' }}
        date={undefined}
        onLocationChange={() => {}}
        onDateChange={() => {}}
      />
    );
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('London (1) → London (3)');
  });

  it('with no stops still offers Unassigned and Whole trip, no Custom, and shows a hint', () => {
    render(<Harness stops={[]} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Where' }));
    expect(optionNames()).toEqual(['Unassigned', 'Whole trip']);
    expect(screen.getByText(/No stops yet/)).toBeInTheDocument();
  });

  it('shows the inherited route date, overrides it, and clears the override', () => {
    let state: { location?: CostLocation; date?: string } = {};
    render(<Harness onState={(s) => { state = s; }} />);
    expect(screen.getByText('No date from the route. Pick one to set it.')).toBeInTheDocument();
    choose('Where', 'Paris');
    expect(screen.getByText(/Date from the route: .*Jun 14.*Jun 18/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Date', { selector: 'input' }), { target: { value: '2026-07-01' } });
    expect(state.date).toBe('2026-07-01');
    expect(screen.getByText('This cost has its own date.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear date' }));
    expect(state.date).toBeUndefined();
    expect(screen.getByText(/Date from the route:/)).toBeInTheDocument();
    // Typing an invalid partial date does not write it.
    fireEvent.change(screen.getByLabelText('Date', { selector: 'input' }), { target: { value: '2026-07-0' } });
    expect(state.date).toBeUndefined();
  });
});

const store = () => useTripStore.getState();

function renderLedger() {
  return render(<CostLedger />);
}

function addCostRaw(name: string, extra: Record<string, unknown> = {}): string {
  store().addCost({ name, currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], ...extra });
  return store().costs[store().costs.length - 1]!.id;
}

beforeEach(() => {
  store().resetTrip();
  store().markClean();
});

describe('ledger location chip', () => {
  it('sets a stop from the row, shows its dates, and keeps the 11-column layout', () => {
    const aId = store().addStop({ label: 'Rome', arriveDate: '2026-06-12', departDate: '2026-06-14' })!;
    const id = addCostRaw('Hotel');
    renderLedger();
    const row = screen.getByText('Hotel').closest('tr')!;
    expect(row.querySelectorAll(':scope > td')).toHaveLength(11);
    fireEvent.click(within(row).getByRole('button', { name: /Location and date for Hotel: Unassigned/ }));
    choose('Where', 'Rome');
    expect(store().costs.find((c) => c.id === id)!.location).toEqual({ kind: 'stop', stopId: aId });
    const chip = within(row).getByRole('button', { name: /Location and date for Hotel: Rome/ });
    expect(chip).toHaveTextContent('Rome');
    expect(chip).toHaveTextContent('Jun 12 – Jun 14');
    expect(row.querySelectorAll(':scope > td')).toHaveLength(11);
    expect(chip.closest('td')).toBe(row.querySelectorAll(':scope > td')[2]);
  });

  it('removes the date and location keys when cleared (no stray undefined keys)', () => {
    const aId = store().addStop({ label: 'Rome', arriveDate: '2026-06-12', departDate: '2026-06-14' })!;
    const id = addCostRaw('Hotel', { location: { kind: 'stop', stopId: aId }, date: '2026-06-20' });
    renderLedger();
    fireEvent.click(screen.getByRole('button', { name: /Location and date for Hotel/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear date' }));
    let cost = store().costs.find((c) => c.id === id)!;
    expect('date' in cost).toBe(false);
    choose('Where', 'Unassigned');
    cost = store().costs.find((c) => c.id === id)!;
    expect('location' in cost).toBe(false);
    expect(JSON.stringify(cost)).not.toMatch(/location|date/);
  });

  it('starts new costs from the last used location and ignores it once its stop is removed', () => {
    const aId = store().addStop({ label: 'Rome' })!;
    addCostRaw('Hotel');
    renderLedger();
    fireEvent.click(screen.getByRole('button', { name: /Location and date for Hotel/ }));
    choose('Where', 'Rome');
    fireEvent.click(screen.getByRole('button', { name: 'Add Cost Entry' }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Rome');
    fireEvent.change(screen.getByPlaceholderText(/Hotel|e\.g\./i), { target: { value: 'Taxi' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(store().costs.find((c) => c.name === 'Taxi')!.location).toEqual({ kind: 'stop', stopId: aId });

    // Removing the stop makes the remembered location stale: new costs start Unassigned.
    act(() => store().removeStop(aId));
    fireEvent.click(screen.getByRole('button', { name: 'Add Cost Entry' }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Unassigned');
  });

  it('forgets the last used location when the trip identity changes', () => {
    addCostRaw('Hotel');
    renderLedger();
    fireEvent.click(screen.getByRole('button', { name: /Location and date for Hotel/ }));
    choose('Where', 'Whole trip');
    fireEvent.click(screen.getByRole('button', { name: 'Add Cost Entry' }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Whole trip');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel editing cost' }));
    act(() => store().resetTrip());
    fireEvent.click(screen.getByRole('button', { name: 'Add Cost Entry' }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Unassigned');
  });

  it('lets the cost form set location and date, and clear them on edit', () => {
    const aId = store().addStop({ label: 'Rome', arriveDate: '2026-06-12', departDate: '2026-06-14' })!;
    const id = addCostRaw('Hotel', { location: { kind: 'stop', stopId: aId }, date: '2026-06-20' });
    renderLedger();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Hotel' }));
    expect(screen.getByRole('combobox', { name: 'Where' })).toHaveTextContent('Rome');
    fireEvent.click(screen.getByRole('button', { name: 'Clear date' }));
    choose('Where', 'Whole trip');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const cost = store().costs.find((c) => c.id === id)!;
    expect(cost.location).toEqual({ kind: 'trip' });
    expect('date' in cost).toBe(false);
  });
});

describe('editCost link validation', () => {
  it('drops dangling locations and bad dates, and removes keys on explicit undefined', () => {
    const aId = store().addStop({ label: 'Rome' })!;
    const id = addCostRaw('Hotel');
    store().editCost(id, { location: { kind: 'stop', stopId: 'missing' }, date: '2026-13-45' });
    let cost = store().costs.find((c) => c.id === id)!;
    expect('location' in cost).toBe(false);
    expect('date' in cost).toBe(false);
    store().editCost(id, { location: { kind: 'leg', fromStopId: aId, toStopId: aId } });
    expect('location' in store().costs.find((c) => c.id === id)!).toBe(false);
    store().editCost(id, { location: { kind: 'stop', stopId: aId }, date: '2026-06-01' });
    cost = store().costs.find((c) => c.id === id)!;
    expect(cost.location).toEqual({ kind: 'stop', stopId: aId });
    expect(cost.date).toBe('2026-06-01');
    store().editCost(id, { location: undefined, date: undefined });
    cost = store().costs.find((c) => c.id === id)!;
    expect(Object.keys(cost)).not.toContain('location');
    expect(Object.keys(cost)).not.toContain('date');
  });

  it('validates links on addCost too', () => {
    const id = addCostRaw('Hotel', { location: { kind: 'stop', stopId: 'missing' }, date: 'nope' });
    const cost = store().costs.find((c) => c.id === id)!;
    expect('location' in cost).toBe(false);
    expect('date' in cost).toBe(false);
  });
});

describe('CostLocationPicker trip dates and layout', () => {
  it('shows the store trip dates in the cost date calendar', () => {
    store().setTripDates('2026-06-10', '2026-06-12');
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    expect(screen.getByRole('grid')).toHaveAttribute('aria-label', 'June 2026');
    expect(screen.getByRole('button', { name: /June 10, 2026, trip start/ })).toHaveAttribute('data-range', 'start');
    expect(screen.getByRole('button', { name: /June 11, 2026/ })).toHaveAttribute('data-range', 'in');
    expect(screen.getByRole('button', { name: /June 12, 2026, trip end/ })).toHaveAttribute('data-range', 'end');
    expect(screen.getByText('Trip: Jun 10, 2026 – Jun 12, 2026')).toBeInTheDocument();
  });
  it('prefers the tripStartDate/tripEndDate props over the store', () => {
    store().setTripDates('2026-06-10', '2026-06-12');
    render(<CostLocationPicker id="t" stops={stops} location={undefined} date={undefined} onLocationChange={() => {}} onDateChange={() => {}} tripStartDate="2027-01-05" tripEndDate="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    expect(screen.getByRole('grid')).toHaveAttribute('aria-label', 'January 2027');
    expect(screen.getByText('Trip starts Jan 5, 2027')).toBeInTheDocument();
  });
  it('puts Where and Date in one flex container only when inline', () => {
    const { container, rerender } = render(<CostLocationPicker id="t" stops={stops} location={undefined} date={undefined} onLocationChange={() => {}} onDateChange={() => {}} inline />);
    const root = container.firstElementChild!;
    expect(root).toHaveClass('cost-where', 'cost-where--inline');
    const kids = Array.from(root.children);
    expect(kids[0]).toHaveClass('cost-where-fields');
    expect(kids[1]).toHaveClass('cost-where-date');
    expect(within(kids[0] as HTMLElement).getByRole('combobox', { name: 'Where' })).toBeInTheDocument();
    rerender(<CostLocationPicker id="t" stops={stops} location={undefined} date={undefined} onLocationChange={() => {}} onDateChange={() => {}} />);
    expect(container.firstElementChild).not.toHaveClass('cost-where--inline');
  });
});
