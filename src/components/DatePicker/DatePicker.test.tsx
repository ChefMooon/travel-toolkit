/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import DatePicker from './DatePicker';
import { activateLanguage } from '@/i18n';

describe('DatePicker calendar accessibility and navigation', () => {
  it('updates the date placeholder when the language changes without changing the value', async () => {
    render(<DatePicker id="date" label="Start date" value="2027-02-28" onChange={vi.fn()} />);
    const input = screen.getByLabelText('Start date');
    expect(input).toHaveAttribute('placeholder', 'YYYY-MM-DD');
    try {
      await act(async () => { await activateLanguage('fr-CA'); });
      expect(input).toHaveAttribute('placeholder', 'AAAA-MM-JJ');
      expect(input).toHaveValue('2027-02-28');
    } finally {
      await act(async () => { await activateLanguage('en'); });
    }
  });
  it('clears a filled date and returns focus to its input', () => {
    function Example() {
      const [value, setValue] = useState('2026-10-15');
      return <DatePicker id="date" label="Start date" value={value} onChange={setValue} />;
    }
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear start date' }));
    expect(screen.getByLabelText('Start date')).toHaveValue('');
    expect(screen.getByLabelText('Start date')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear start date' })).not.toBeInTheDocument();
  });
  it('selects the current local date and restores focus when Today is enabled', () => {
    const onChange = vi.fn();
    render(<DatePicker id="date" label="Start date" value="2020-01-01" onChange={onChange} showToday />);
    const trigger = screen.getByRole('button', { name: 'Choose start date' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    const now = new Date();
    const expected = `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(onChange).toHaveBeenCalledWith(expected);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('uses shared month selection and year step modifiers', () => {
    render(<DatePicker id="date" label="Start date" value="2026-10-15" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose start date' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Choose month' }));
    fireEvent.click(screen.getByRole('option', { name: 'November' }));
    expect(screen.getByRole('grid', { name: 'November 2026' })).toBeInTheDocument();
    const increase = screen.getByRole('button', { name: 'Increase Choose year' });
    fireEvent.click(increase);
    expect(screen.getByRole('grid', { name: 'November 2027' })).toBeInTheDocument();
    fireEvent.click(increase, { shiftKey: true });
    expect(screen.getByRole('grid', { name: 'November 2037' })).toBeInTheDocument();
    fireEvent.click(increase, { shiftKey: true, ctrlKey: true });
    expect(screen.getByRole('grid', { name: 'November 2137' })).toBeInTheDocument();
  });

  it('shows date format help on hover and click while preserving the input description', () => {
    render(<DatePicker id="date" label="Start date" value="" onChange={vi.fn()} />);
    const info = screen.getByRole('button', { name: 'Start date format information' });
    fireEvent.pointerEnter(info, { pointerType: 'mouse' });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Enter date as YYYY-MM-DD.');
    fireEvent.pointerLeave(info, { pointerType: 'mouse' });
    fireEvent.click(info);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Enter date as YYYY-MM-DD.');
    expect(screen.getByLabelText('Start date')).toHaveAccessibleDescription('Enter date as YYYY-MM-DD.');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('focuses the selected day without scrolling the page', () => {
    const focus = vi.spyOn(HTMLButtonElement.prototype, 'focus');
    render(<DatePicker id="date" label="Start date" value="2028-02-29" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose start date' }));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('uses grid rows and gridcells with one roving day tab stop', () => {
    render(<DatePicker id="date" label="Start date" value="2028-02-29" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose start date' }));
    const grid = screen.getByRole('grid', { name: 'February 2028' });
    expect(grid.closest('[role="dialog"]')?.parentElement).toBe(document.body);
    expect(within(grid).getAllByRole('row').length).toBeGreaterThanOrEqual(4);
    expect(within(grid).getAllByRole('gridcell')).toHaveLength(within(grid).getAllByRole('row').length * 7);
    const tabbableDays = within(grid).getAllByRole('button').filter((button) => button.getAttribute('tabindex') === '0');
    expect(tabbableDays).toHaveLength(1);
    expect(tabbableDays[0]).toHaveAccessibleName('Tuesday, February 29, 2028');
    expect(within(grid).getByRole('gridcell', { selected: true })).toContainElement(tabbableDays[0]!);
  });

  it('moves focus and view across months, and Shift+PageDown advances a year', () => {
    render(<DatePicker id="date" label="Start date" value="2028-01-31" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose start date' }));
    const grid = screen.getByRole('grid');
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(screen.getByRole('grid', { name: 'February 2028' })).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('data-day', '1');
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'PageDown', shiftKey: true });
    expect(screen.getByRole('grid', { name: 'February 2029' })).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('data-day', '1');
  });

  it('restores focus to the calendar trigger on Escape and exposes the input format hint', () => {
    render(<DatePicker id="date" label="Start date" value="" onChange={vi.fn()} />);
    const input = screen.getByLabelText('Start date');
    expect(input).toHaveAccessibleDescription('Enter date as YYYY-MM-DD.');
    const trigger = screen.getByRole('button', { name: 'Choose start date' });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports direct year selection and places the popup above the fixed mobile navigation', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 812 });
    const mobileNav = document.createElement('nav');
    mobileNav.className = 'mobile-nav';
    document.body.append(mobileNav);
    vi.spyOn(mobileNav, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 754, left: 0, right: 375, top: 754, bottom: 812, width: 375, height: 58, toJSON: () => ({}) });
    render(<DatePicker id="date" label="Start date" value="2026-10-15" onChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Choose start date' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({ x: 331, y: 700, left: 331, right: 375, top: 700, bottom: 744, width: 44, height: 44, toJSON: () => ({}) });
    fireEvent.click(trigger);
    const popup = screen.getByRole('dialog');
    Object.defineProperty(popup, 'scrollHeight', { configurable: true, value: 281 });
    const year = screen.getByRole('spinbutton', { name: 'Choose year' });
    fireEvent.change(year, { target: { value: '2031' } });
    fireEvent.blur(year);
    expect(screen.getByRole('grid', { name: 'October 2031' })).toBeInTheDocument();
    await waitFor(() => expect(popup).toHaveStyle({ position: 'fixed', left: '63px', top: '413px' }));
    expect(Number.parseFloat(popup.style.top) + 281).toBeLessThanOrEqual(742);
    mobileNav.remove();
  });
});

describe('DatePicker trip range', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Choose cost date' }));
  const day = (n: number) => screen.getByRole('button', { name: new RegExp(`^[A-Za-z]+, [A-Za-z]+ ${n}, 2026`) });
  it('marks the start, end and in-between days and keeps the selected day selected', () => {
    render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={vi.fn()} rangeStart="2026-06-03" rangeEnd="2026-06-07" />);
    open();
    expect(day(2)).not.toHaveAttribute('data-range');
    expect(day(3)).toHaveAttribute('data-range', 'start');
    expect(day(4)).toHaveAttribute('data-range', 'in');
    expect(day(5)).toHaveAttribute('data-range', 'in');
    expect(day(5).closest('[role="gridcell"]')).toHaveAttribute('aria-selected', 'true');
    expect(day(7)).toHaveAttribute('data-range', 'end');
    expect(day(8)).not.toHaveAttribute('data-range');
    expect(day(3).getAttribute('aria-label')).toMatch(/, trip start$/);
    expect(day(7).getAttribute('aria-label')).toMatch(/, trip end$/);
    expect(day(4).getAttribute('aria-label')).not.toMatch(/trip/);
    expect(screen.getByText('Trip: Jun 3, 2026 – Jun 7, 2026')).toBeInTheDocument();
  });
  it('marks a single side and shows the one-sided legend', () => {
    const { unmount } = render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={vi.fn()} rangeStart="2026-06-03" />);
    open();
    expect(day(3)).toHaveAttribute('data-range', 'only');
    expect(day(4)).not.toHaveAttribute('data-range');
    expect(screen.getByText('Trip starts Jun 3, 2026')).toBeInTheDocument();
    unmount();
    render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={vi.fn()} rangeEnd="2026-06-09" />);
    open();
    expect(day(9)).toHaveAttribute('data-range', 'only');
    expect(screen.getByText('Trip ends Jun 9, 2026')).toBeInTheDocument();
  });
  it('shows no marks or legend without a range, and coexists with Today', () => {
    const { unmount } = render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={vi.fn()} />);
    open();
    expect(document.querySelector('[data-range]')).toBeNull();
    expect(screen.queryByText(/^Trip/)).not.toBeInTheDocument();
    unmount();
    render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={vi.fn()} rangeStart="2026-06-03" rangeEnd="2026-06-07" showToday />);
    open();
    expect(screen.getByText(/^Trip:/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
  });
  it('opens on the range start month when empty, and keeps selection unrestricted', () => {
    const onChange = vi.fn();
    render(<DatePicker id="d" label="Cost date" value="" onChange={onChange} rangeStart="2031-03-10" rangeEnd="2031-03-20" />);
    open();
    expect(screen.getByRole('grid')).toHaveAttribute('aria-label', 'March 2031');
    fireEvent.click(screen.getByRole('button', { name: /March 25, 2031/ }));
    expect(onChange).toHaveBeenCalledWith('2031-03-25');
  });
  it('opens on the range end month when only an end exists', () => {
    render(<DatePicker id="d" label="Cost date" value="" onChange={vi.fn()} rangeEnd="2031-08-10" />);
    open();
    expect(screen.getByRole('grid')).toHaveAttribute('aria-label', 'August 2031');
  });
  it('disables dates before the optional minimum and does not select them', () => {
    const onChange = vi.fn();
    render(<DatePicker id="d" label="Cost date" value="2026-06-05" onChange={onChange} minDate="2026-06-05" />);
    open();
    const dayBeforeMinimum = screen.getByRole('button', { name: /June 4, 2026/ });
    expect(dayBeforeMinimum).toBeDisabled();
    fireEvent.click(dayBeforeMinimum);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /June 6, 2026/ }));
    expect(onChange).toHaveBeenCalledWith('2026-06-06');
  });
});
