/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ExtraCurrencies from '@/components/ExtraCurrencies';
import { useDisclosureStore } from '@/store/disclosureStore';
import { useTripStore } from '@/store/tripStore';
import { CURRENCIES } from '@/store/types';

const store = () => useTripStore.getState();

function expandPanel() {
  fireEvent.click(screen.getByRole('button', { name: 'Extra currencies' }));
}

beforeEach(() => {
  store().resetTrip();
  act(() => {
    useTripStore.setState({
      region: 'Europe',
      extraCurrencies: [],
      costs: [],
      targetCurrency: 'USD',
    });
  });
});

describe('ExtraCurrencies', () => {
  it('renders the section heading, hint, and empty state', () => {
    render(<ExtraCurrencies />);

    expect(screen.getByRole('heading', { name: 'Extra currencies', level: 3 })).toBeInTheDocument();
    const hint = 'Use currencies from outside this region, such as JPY on a Europe trip.';
    const info = screen.getByRole('button', { name: hint });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.pointerEnter(info, { pointerType: 'mouse' });
    expect(screen.getByRole('tooltip')).toHaveTextContent(hint);
    fireEvent.pointerLeave(info, { pointerType: 'mouse' });
    fireEvent.click(info);
    expect(screen.getByRole('tooltip')).toHaveTextContent(hint);

    const toggle = screen.getByRole('button', { name: 'Extra currencies' });
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(panel).toHaveAttribute('inert');

    expandPanel();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('No extra currencies yet.')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveAttribute('inert');
  });

  it('adds JPY through the Select and removes it from the addable options', () => {
    render(<ExtraCurrencies />);
    expandPanel();

    fireEvent.click(screen.getByRole('combobox', { name: 'Add currency' }));
    fireEvent.click(screen.getByRole('option', { name: 'JPY' }));

    expect(store().extraCurrencies).toEqual(['JPY']);
    expect(screen.getByText('JPY')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: 'Add currency' }));
    expect(screen.queryByRole('option', { name: 'JPY' })).not.toBeInTheDocument();
  });

  it('never offers USD, CAD, region, or cost currencies', () => {
    act(() => {
      store().addCost({
        name: 'Tokyo hotel',
        currency: 'JPY',
        value: 100,
        markupOverride: null,
        splitType: 'shared',
        assignedCoupleIds: [],
      });
    });
    render(<ExtraCurrencies />);
    expandPanel();

    fireEvent.click(screen.getByRole('combobox', { name: 'Add currency' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);

    expect(options).not.toContain('USD');
    expect(options).not.toContain('CAD');
    expect(options).not.toContain('EUR');
    expect(options).not.toContain('GBP');
    expect(options).not.toContain('JPY');
  });

  it('removes an extra currency when its chip is not in use', () => {
    act(() => store().addExtraCurrency('JPY'));
    render(<ExtraCurrencies />);
    expandPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Remove JPY' }));

    expect(store().extraCurrencies).toEqual([]);
    expect(screen.getByText('No extra currencies yet.')).toBeInTheDocument();
  });

  it('disables removal and explains why an in-use currency cannot be removed', () => {
    act(() => {
      store().addExtraCurrency('JPY');
      useTripStore.setState({ targetCurrency: 'JPY' });
    });
    render(<ExtraCurrencies />);
    expandPanel();

    const removeButton = screen.getByRole('button', { name: 'Remove JPY' });
    expect(removeButton).toBeDisabled();
    expect(removeButton).toHaveAttribute('aria-disabled', 'true');
    expect(removeButton).toHaveAttribute('title', 'JPY is used by a cost or is the trip currency, so it cannot be removed.');
  });

  it('keeps chips in the store-sorted order', () => {
    act(() => {
      store().addExtraCurrency('THB');
      store().addExtraCurrency('JPY');
      store().addExtraCurrency('AUD');
    });
    render(<ExtraCurrencies />);
    expandPanel();

    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Remove AUD',
      'Remove JPY',
      'Remove THB',
    ]);
  });

  it('hides the add control when all supported currencies are already in the trip', () => {
    act(() => useTripStore.setState({ extraCurrencies: [...CURRENCIES] }));
    render(<ExtraCurrencies />);

    expandPanel();
    expect(screen.queryByRole('combobox', { name: 'Add currency' })).not.toBeInTheDocument();
  });

  it('shows "None" as the closed summary when there are no extra currencies', () => {
    render(<ExtraCurrencies />);

    expect(screen.getByText('None')).toBeInTheDocument();
  });

  it('lists the extra currency codes in the closed summary', () => {
    act(() => {
      store().addExtraCurrency('JPY');
      store().addExtraCurrency('AUD');
    });
    render(<ExtraCurrencies />);

    const sorted = store().extraCurrencies.join(', ');
    expect(sorted).toContain(', ');
    expect(screen.getByText(sorted)).toBeInTheDocument();
  });

  it('updates the closed summary after adding a currency', () => {
    render(<ExtraCurrencies />);
    expandPanel();
    fireEvent.click(screen.getByRole('combobox', { name: 'Add currency' }));
    fireEvent.click(screen.getByRole('option', { name: 'JPY' }));
    fireEvent.click(screen.getByRole('button', { name: 'Extra currencies' }));

    expect(screen.getByText('JPY', { selector: '.disclosure-summary' })).toBeInTheDocument();
  });

  it('keeps the summary out of the toggle accessible name', () => {
    render(<ExtraCurrencies />);

    expect(screen.getByRole('button', { name: 'Extra currencies' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /None/ })).not.toBeInTheDocument();
  });

  it('hides the summary while open', () => {
    render(<ExtraCurrencies />);
    expandPanel();

    expect(screen.queryByText('None')).not.toBeInTheDocument();
  });

  it('mounts open when the stored disclosure state is open', () => {
    act(() => useDisclosureStore.setState({ open: { 'extra-currencies': true } }));
    render(<ExtraCurrencies />);

    expect(screen.getByRole('button', { name: 'Extra currencies' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('persists toggling to the disclosure store', () => {
    render(<ExtraCurrencies />);
    expandPanel();
    expect(useDisclosureStore.getState().open['extra-currencies']).toBe(true);

    expandPanel();
    expect(useDisclosureStore.getState().open['extra-currencies']).toBe(false);
  });
});
