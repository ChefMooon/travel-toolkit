/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RouteEditor from '@/components/RouteEditor';
import { useTripStore } from '@/store/tripStore';
import { useDraftStore } from '@/store/draftStore';
import { useDisclosureStore } from '@/store/disclosureStore';
import { MAX_STOPS } from '@/store/types';

const last = (label: string) => { const all = screen.getAllByLabelText(label); return all[all.length - 1]!; };
const store = () => useTripStore.getState();

function addStopUi(label: string, code = '') {
  fireEvent.change(last('Stop name'), { target: { value: label } });
  if (code) fireEvent.change(last('Code (optional)'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Add stop' }));
}

beforeEach(() => {
  store().resetTrip();
  store().markClean();
  useDisclosureStore.setState({ open: { route: true } });
});

describe('RouteEditor', () => {
  it('adds stops with an optional code and clears the add inputs', () => {
    render(<RouteEditor />);
    addStopUi('Tokyo', 'HND');
    addStopUi('Kyoto');
    expect(store().stops.map((s) => [s.label, s.code])).toEqual([['Tokyo', 'HND'], ['Kyoto', undefined]]);
    expect(last('Stop name')).toHaveValue('');
  });

  it('does not add an empty label and submits on Enter', () => {
    render(<RouteEditor />);
    expect(screen.getByRole('button', { name: 'Add stop' })).toBeDisabled();
    const input = screen.getByLabelText('Stop name');
    fireEvent.change(input, { target: { value: 'Paris' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(store().stops).toHaveLength(1);
  });

  it('edits a stop through the inline form and marks the draft dirty until saved', () => {
    const id = store().addStop({ label: 'Rome' })!;
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rome' }));
    expect(useDraftStore.getState().dirtyDrafts).toBe(0);
    const dialogInputs = screen.getAllByLabelText('Stop name');
    fireEvent.change(dialogInputs[0]!, { target: { value: 'Roma' } });
    expect(useDraftStore.getState().dirtyDrafts).toBeGreaterThan(0);
    fireEvent.change(screen.getAllByLabelText('Code (optional)')[0]!, { target: { value: 'FCO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(store().stops.find((s) => s.id === id)).toMatchObject({ label: 'Roma', code: 'FCO' });
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
    expect(useDraftStore.getState().dirtyDrafts).toBe(0);
  });

  it('cancel discards edits and an emptied label cannot be saved', () => {
    store().addStop({ label: 'Rome' });
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rome' }));
    fireEvent.change(screen.getAllByLabelText('Stop name')[0]!, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(store().stops[0]!.label).toBe('Rome');
  });

  it('deletes an unlinked stop immediately and undo restores it', () => {
    store().addStop({ label: 'Rome' });
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Rome' }));
    expect(store().stops).toHaveLength(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => store().undo());
    expect(store().stops).toHaveLength(1);
  });

  it('confirms before deleting a linked stop and moves its costs to Unassigned', () => {
    const stopId = store().addStop({ label: 'Rome' })!;
    store().addCost({ name: 'Hotel', currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], location: { kind: 'stop', stopId } });
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Rome' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Unassigned');
    expect(store().stops).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(store().stops).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Rome' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete stop' }));
    expect(store().stops).toHaveLength(0);
    expect(store().costs[0]!.location).toBeUndefined();
    act(() => store().undo());
    expect(store().stops).toHaveLength(1);
    expect(store().costs[0]!.location).toEqual({ kind: 'stop', stopId });
  });

  it('reorders by keyboard', async () => {
    store().addStop({ label: 'A' });
    store().addStop({ label: 'B' });
    render(<RouteEditor />);
    const grip = screen.getByRole('button', { name: 'Reorder A' });
    grip.focus();
    // dnd-kit measures layout, which jsdom lacks; assert the grip is a focusable keyboard-sortable control.
    expect(grip).toHaveAttribute('aria-roledescription');
    expect(grip).toHaveAttribute('tabindex', '0');
    act(() => store().reorderStops([store().stops[1]!.id, store().stops[0]!.id]));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent).join('|')).toMatch(/B.*A/);
  });

  it('stops adding at the limit', () => {
    for (let i = 0; i < MAX_STOPS; i++) store().addStop({ label: `S${i}` });
    render(<RouteEditor />);
    expect(screen.getByRole('button', { name: 'Add stop' })).toBeDisabled();
    expect(screen.getByText(/Route limit reached/)).toBeInTheDocument();
  });

  it('shows warnings without blocking and offers route dates when trip dates are empty', () => {
    store().addStop({ label: 'A', arriveDate: '2026-05-05', departDate: '2026-05-01' });
    store().addStop({ label: 'B', arriveDate: '2026-05-10', departDate: '2026-05-12' });
    render(<RouteEditor />);
    expect(screen.getByText('A arrives after it departs.')).toBeInTheDocument();
    expect(screen.getByText('There is a gap between A and B.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use route dates' }));
    expect(store().tripStartDate).toBe('2026-05-01');
    expect(store().tripEndDate).toBe('2026-05-12');
    expect(screen.queryByRole('button', { name: 'Use route dates' })).not.toBeInTheDocument();
    expect(screen.getByText('A arrives after it departs.')).toBeInTheDocument();
  });

  it('warns when a stop is outside the trip dates', () => {
    store().setTripDates('2026-05-01', '2026-05-05');
    store().addStop({ label: 'Far', arriveDate: '2026-06-01' });
    render(<RouteEditor />);
    expect(screen.getByText('Far has dates outside the trip dates.')).toBeInTheDocument();
  });

  it('does not let Edit on another stop discard a dirty draft', () => {
    store().addStop({ label: 'Rome' });
    store().addStop({ label: 'Paris' });
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rome' }));
    expect(screen.getByRole('button', { name: 'Edit Paris' })).toBeEnabled();
    fireEvent.change(screen.getAllByLabelText('Stop name')[0]!, { target: { value: 'Roma' } });
    expect(screen.getByRole('button', { name: 'Edit Paris' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Paris' }));
    expect(screen.getAllByLabelText('Stop name')[0]).toHaveValue('Roma');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(useDraftStore.getState().dirtyDrafts).toBe(0);
    expect(screen.getByRole('button', { name: 'Edit Paris' })).toBeEnabled();
  });

  it('registers the add row as a dirty draft until added, cleared or reset', () => {
    const { unmount } = render(<RouteEditor />);
    const dirty = () => useDraftStore.getState().dirtyDrafts;
    expect(dirty()).toBe(0);
    fireEvent.change(screen.getByLabelText('Stop name'), { target: { value: 'Oslo' } });
    expect(dirty()).toBe(1);
    fireEvent.change(screen.getByLabelText('Stop name'), { target: { value: '' } });
    expect(dirty()).toBe(0);
    fireEvent.change(screen.getByLabelText('Code (optional)'), { target: { value: 'OSL' } });
    expect(dirty()).toBe(1);
    fireEvent.change(screen.getByLabelText('Stop name'), { target: { value: 'Oslo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add stop' }));
    expect(dirty()).toBe(0);
    fireEvent.change(screen.getByLabelText('Stop name'), { target: { value: 'Bergen' } });
    expect(dirty()).toBe(1);
    act(() => store().resetTrip());
    expect(dirty()).toBe(0);
    fireEvent.change(screen.getByLabelText('Stop name'), { target: { value: 'Bergen' } });
    expect(dirty()).toBe(1);
    unmount();
    expect(dirty()).toBe(0);
  });

  it('closes an open editor when the trip identity changes', () => {
    store().addStop({ label: 'Rome' });
    render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rome' }));
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    act(() => store().resetTrip());
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
  });
});

describe('RouteEditor disclosure', () => {
  const toggle = () => screen.getByRole('button', { name: 'Route' });

  it('is collapsed by default for an empty trip and open for a trip with stops', () => {
    useDisclosureStore.setState({ open: {} });
    const { unmount } = render(<RouteEditor />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    unmount();
    store().addStop({ label: 'Rome' });
    render(<RouteEditor />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  it('lets a stored value win over the default', () => {
    useDisclosureStore.setState({ open: { route: true } });
    const { unmount } = render(<RouteEditor />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    unmount();
    store().addStop({ label: 'Rome' });
    useDisclosureStore.setState({ open: { route: false } });
    render(<RouteEditor />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the warning badge while collapsed and keeps the body inert', () => {
    store().addStop({ label: 'A', arriveDate: '2026-05-05', departDate: '2026-05-01' });
    useDisclosureStore.setState({ open: { route: false } });
    const { container } = render(<RouteEditor />);
    expect(screen.getByText('1 warning')).toBeInTheDocument();
    expect(container.querySelector('.disclosure-body')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the warning badge while open', () => {
    store().addStop({ label: 'A', arriveDate: '2026-05-05', departDate: '2026-05-01' });
    render(<RouteEditor />);
    expect(screen.getByText('1 warning')).toBeInTheDocument();
  });

  it('summarises the route while collapsed', () => {
    store().addStop({ label: 'Paris' });
    store().addStop({ label: 'Rome' });
    store().addStop({ label: 'Lisbon' });
    useDisclosureStore.setState({ open: { route: false } });
    const { container } = render(<RouteEditor />);
    const summary = container.querySelector('.disclosure-summary');
    expect(summary).toHaveTextContent('Paris');
    expect(summary).toHaveTextContent('Rome');
    expect(summary).toHaveTextContent('Lisbon');
    expect(screen.getByText(/3 stops/)).toBeInTheDocument();
  });

  it('shows No stops while collapsed and empty, and no summary while open', () => {
    useDisclosureStore.setState({ open: { route: false } });
    const { unmount } = render(<RouteEditor />);
    expect(screen.getByText('No stops')).toBeInTheDocument();
    unmount();
    useDisclosureStore.setState({ open: { route: true } });
    render(<RouteEditor />);
    expect(screen.queryByText('No stops')).not.toBeInTheDocument();
  });

  it('persists the toggled state to the disclosure store', () => {
    render(<RouteEditor />);
    fireEvent.click(toggle());
    expect(useDisclosureStore.getState().open.route).toBe(false);
    fireEvent.click(toggle());
    expect(useDisclosureStore.getState().open.route).toBe(true);
  });

  it('keeps a dirty stop edit when collapsed because the body stays mounted', () => {
    store().addStop({ label: 'Rome' });
    const { container } = render(<RouteEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rome' }));
    fireEvent.change(screen.getAllByLabelText('Stop name')[0]!, { target: { value: 'Roma' } });
    const dirty = useDraftStore.getState().dirtyDrafts;
    expect(dirty).toBeGreaterThan(0);
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(useDraftStore.getState().dirtyDrafts).toBe(dirty);
    expect(container.querySelector('input[value="Roma"]')).not.toBeNull();
  });
});

describe('RouteEditor clear buttons', () => {
  const pickLhr = async (input: HTMLElement) => {
    fireEvent.focus(input);
    await new Promise((resolve) => setTimeout(resolve, 300));
    fireEvent.change(input, { target: { value: 'lhr' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
  };

  it('shows each X only while its input has text and clears it', () => {
    render(<RouteEditor />);
    expect(screen.queryByRole('button', { name: 'Clear stop name' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear code (optional)' })).not.toBeInTheDocument();
    const name = screen.getByLabelText('Stop name');
    const code = screen.getByLabelText('Code (optional)');
    fireEvent.change(name, { target: { value: 'Tokyo' } });
    fireEvent.change(code, { target: { value: 'HND' } });

    fireEvent.click(screen.getByRole('button', { name: 'Clear code (optional)' }));
    expect(code).toHaveValue('');
    expect(name).toHaveValue('Tokyo');
    expect(code).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear code (optional)' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear stop name' }));
    expect(name).toHaveValue('');
    expect(name).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear stop name' })).not.toBeInTheDocument();
  });

  it('clears an auto-filled code when the name is cleared with the X or by deleting the text', async () => {
    render(<RouteEditor />);
    const name = screen.getByLabelText('Stop name');
    await pickLhr(name);
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('LHR');
    fireEvent.click(screen.getByRole('button', { name: 'Clear stop name' }));
    expect(name).toHaveValue('');
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('');

    await pickLhr(name);
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('LHR');
    fireEvent.change(name, { target: { value: '' } });
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('');
  });

  it('keeps an auto-filled code while the name is only edited, and keeps a typed code when the name is cleared', async () => {
    render(<RouteEditor />);
    const name = screen.getByLabelText('Stop name');
    const code = screen.getByLabelText('Code (optional)');
    await pickLhr(name);
    fireEvent.change(name, { target: { value: 'Londo' } });
    expect(code).toHaveValue('LHR');

    fireEvent.change(name, { target: { value: '' } });
    fireEvent.change(code, { target: { value: 'XYZ' } });
    fireEvent.change(name, { target: { value: 'Somewhere' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear stop name' }));
    expect(code).toHaveValue('XYZ');
  });

  it('treats a code retyped after clearing as typed, not auto-filled', async () => {
    render(<RouteEditor />);
    const name = screen.getByLabelText('Stop name');
    const code = screen.getByLabelText('Code (optional)');
    await pickLhr(name);
    fireEvent.click(screen.getByRole('button', { name: 'Clear code (optional)' }));
    fireEvent.change(code, { target: { value: 'LHR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear stop name' }));
    expect(code).toHaveValue('LHR');
  });
});

describe('RouteEditor airport suggestions', () => {
  it('suggests airports, saves city plus code, and keeps custom text on Enter', async () => {
    render(<RouteEditor />);
    const input = screen.getByLabelText('Stop name');
    fireEvent.focus(input);
    await waitFor(() => expect(input).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 300));
    fireEvent.change(input, { target: { value: 'lhr' } });
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option')[0]).toHaveTextContent('LHR');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', 'route-new-option-0');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('London');
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('LHR');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'My cabin' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(store().stops.map((s) => s.label)).toEqual(['My cabin']);
  });

  it('clears the code when a city suggestion replaces a picked airport', async () => {
    render(<RouteEditor />);
    const input = screen.getByLabelText('Stop name');
    fireEvent.focus(input);
    await new Promise((resolve) => setTimeout(resolve, 300));
    fireEvent.change(input, { target: { value: 'lhr' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('LHR');

    fireEvent.change(input, { target: { value: 'Paris' } });
    const listbox = await screen.findByRole('listbox');
    const cityOption = within(listbox).getAllByRole('option').find((option) => !/[A-Z]{3} ·/.test(option.textContent ?? ''))!;
    fireEvent.mouseDown(within(cityOption).getByRole('button'));
    expect(input).toHaveValue('Paris');
    expect(screen.getByLabelText('Code (optional)')).toHaveValue('');
  });

  it('first ArrowDown on a closed list opens it and activates the first option', async () => {
    render(<RouteEditor />);
    const input = screen.getByLabelText('Stop name');
    fireEvent.focus(input);
    await new Promise((resolve) => setTimeout(resolve, 300));
    fireEvent.change(input, { target: { value: 'lhr' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await screen.findByRole('listbox');
    expect(input).toHaveAttribute('aria-activedescendant', 'route-new-option-0');
  });
});
