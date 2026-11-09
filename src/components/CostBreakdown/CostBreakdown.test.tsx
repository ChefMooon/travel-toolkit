/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDisclosureStore } from '@/store/disclosureStore';
import CostBreakdown from './CostBreakdown';
import { buildCostBreakdown } from '@/lib/calculations';
import { formatCurrency } from '@/i18n/format';
import type { CostEntry, Couple, ExchangeRate, Stop } from '@/store/types';

const couples: Couple[] = [
  { id: 'c1', name: 'One', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
  { id: 'c2', name: 'Two', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
];
const stops: Stop[] = [
  { id: 's1', label: 'London' },
  { id: 's2', label: 'Paris' },
  { id: 's3', label: 'London' },
];
const rates: ExchangeRate[] = [
  { currency: 'USD', rateToUSD: 1 },
  { currency: 'EUR', rateToUSD: 1.1 },
];

let n = 0;
function cost(o: Partial<CostEntry> = {}): CostEntry {
  n++;
  return {
    id: `k${n}`, name: 'x', currency: 'USD', value: 100, markupOverride: null,
    splitType: 'shared', assignedCoupleIds: [], sortOrder: n, ...o,
  };
}

function setup(costs: CostEntry[], opts: { c?: Couple[]; r?: ExchangeRate[]; s?: Stop[] } = {}) {
  const s = opts.s ?? stops;
  const breakdown = buildCostBreakdown({
    couples: opts.c ?? couples, costs, stops: s, globalMarkup: 0,
    exchangeRates: opts.r ?? rates, targetCurrency: 'USD',
  });
  render(<CostBreakdown breakdown={breakdown} stops={s} costCount={costs.length} defaultOpen />);
  return breakdown;
}

const legendItems = () => screen.getAllByRole('listitem');

describe('CostBreakdown', () => {
  const costs = () => [
    cost({ value: 60, location: { kind: 'stop', stopId: 's1' }, type: 'food' }),
    cost({ value: 20, location: { kind: 'stop', stopId: 's2' }, type: 'tours' }),
    cost({ value: 15, location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' }, type: 'food' }),
    cost({ value: 5 }),
  ];

  it('shows the location view by default with every value as legend text and a labelled bar', () => {
    const b = setup(costs());
    const items = legendItems();
    expect(items).toHaveLength(b.byLocation.length);
    expect(items).toHaveLength(4);
    expect(within(items[0]!).getByText('London (1)')).toBeInTheDocument();
    expect(within(items[0]!).getByText(formatCurrency(60, 'USD'))).toBeInTheDocument();
    expect(within(items[0]!).getByText('60%')).toBeInTheDocument();
    expect(screen.getByText('London (1) → Paris')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    const bar = screen.getByRole('img');
    expect(bar).toHaveAttribute('aria-label', expect.stringMatching(/^Split by location: London \(1\) 60%, Paris 20%, .*Unassigned 5%$/));
    expect(bar.querySelectorAll('i')).toHaveLength(4);
    expect(bar).toHaveClass('dr-bar');
  });

  it('shows each legend row equal to buildCostBreakdown output', () => {
    const b = setup(costs());
    legendItems().forEach((item, i) => {
      expect(within(item).getByText(formatCurrency(b.byLocation[i]!.amount!, 'USD'))).toBeInTheDocument();
    });
  });

  it('switches to the type view with type colours and labels', () => {
    setup(costs());
    fireEvent.click(screen.getByRole('radio', { name: 'Type' }));
    const items = legendItems();
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText('Tours')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Food')).toBeInTheDocument();
    expect(within(items[1]!).getByText(formatCurrency(75, 'USD'))).toBeInTheDocument();
    expect(within(items[2]!).getByText('Other')).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', expect.stringMatching(/^Split by cost type: /));
    expect(screen.getByRole('img').querySelector('i')).toHaveStyle('--c: #4AACB0');
    fireEvent.click(screen.getByRole('radio', { name: 'Location' }));
    expect(legendItems()).toHaveLength(4);
  });

  it('notes unassigned and excluded costs with counts', () => {
    setup([
      ...costs(),
      cost({ splitType: 'individual', assignedCoupleIds: [], location: { kind: 'trip' } }),
      cost({ splitType: 'individual', assignedCoupleIds: [], location: { kind: 'trip' } }),
    ]);
    expect(screen.getByTestId('breakdown-unassigned')).toHaveTextContent('1 cost unassigned');
    expect(screen.getByTestId('breakdown-excluded')).toHaveTextContent('2 costs excluded: not assigned to any group');
    fireEvent.click(screen.getByRole('radio', { name: 'Type' }));
    expect(screen.queryByTestId('breakdown-unassigned')).not.toBeInTheDocument();
    expect(screen.getByTestId('breakdown-excluded')).toBeInTheDocument();
  });

  it('shows a missing-rates note instead of any numbers', () => {
    setup([cost({ currency: 'GBP', value: 50, location: { kind: 'trip' } }), cost({ value: 10 })]);
    expect(screen.getByTestId('breakdown-missing-rates')).toHaveTextContent('Add exchange rates for GBP');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('prompts to add a group when there are none', () => {
    setup([cost({ value: 10 })], { c: [] });
    expect(screen.getByTestId('breakdown-no-groups')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows a friendly empty state with no costs', () => {
    setup([]);
    expect(screen.getByTestId('breakdown-no-costs')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('avoids NaN percentages when the total is zero', () => {
    setup([cost({ value: 0, location: { kind: 'stop', stopId: 's2' } })]);
    expect(document.body.textContent).not.toMatch(/NaN/);
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  describe('collapsible', () => {
    const renderCollapsed = () => {
      const s = stops;
      const breakdown = buildCostBreakdown({
        couples, costs: costs(), stops: s, globalMarkup: 0, exchangeRates: rates, targetCurrency: 'USD',
      });
      render(
        <CostBreakdown breakdown={breakdown} stops={s} costCount={4}>
          <button type="button" data-testid="print-open">Print</button>
        </CostBreakdown>,
      );
    };

    it('is collapsed by default with only the heading and toggle', () => {
      renderCollapsed();
      expect(screen.getByRole('heading', { name: 'Cost breakdown' })).toBeInTheDocument();
      const toggle = screen.getByRole('button', { name: 'Cost breakdown' });
      const panel = document.getElementById(toggle.getAttribute('aria-controls')!);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(panel).toHaveAttribute('aria-hidden', 'true');
      expect(panel).toHaveAttribute('inert');
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
    });

    it('expands and collapses on click', () => {
      renderCollapsed();
      const toggle = screen.getByRole('button', { name: 'Cost breakdown' });
      const panel = document.getElementById(toggle.getAttribute('aria-controls')!);
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(panel).toHaveAttribute('aria-hidden', 'false');
      expect(panel).not.toHaveAttribute('inert');
      expect(legendItems()).toHaveLength(4);
      expect(screen.getByRole('radio', { name: 'Type' })).toBeInTheDocument();
      expect(screen.getByTestId('print-open')).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(panel).toHaveAttribute('aria-hidden', 'true');
      expect(panel).toHaveAttribute('inert');
      expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument();
    });

    it('is a focusable native button, so Enter and Space operate it', () => {
      renderCollapsed();
      const toggle = screen.getByRole('button', { name: 'Cost breakdown' });
      expect(toggle.tagName).toBe('BUTTON');
      expect(toggle).toHaveAttribute('type', 'button');
      toggle.focus();
      expect(document.activeElement).toBe(toggle);
      expect(toggle).toHaveAttribute('aria-controls');
    });
  });

  describe('persisted open state', () => {
    const build = () => buildCostBreakdown({
      couples, costs: [cost({ value: 10, location: { kind: 'stop', stopId: 's1' } })], stops, globalMarkup: 0,
      exchangeRates: rates, targetCurrency: 'USD',
    });
    const ui = (props: { defaultOpen?: boolean; lockOpen?: boolean } = {}) => (
      <CostBreakdown breakdown={build()} stops={stops} costCount={1} {...props} />
    );

    it('honors the stored open state on mount', () => {
      useDisclosureStore.setState({ open: { 'cost-breakdown': true } });
      render(ui());
      expect(screen.getByRole('button', { name: 'Cost breakdown' })).toHaveAttribute('aria-expanded', 'true');
      expect(legendItems()).toHaveLength(1);
    });

    it('writes the toggled state to the store', () => {
      render(ui());
      const toggle = screen.getByRole('button', { name: 'Cost breakdown' });
      fireEvent.click(toggle);
      expect(useDisclosureStore.getState().open['cost-breakdown']).toBe(true);
      fireEvent.click(toggle);
      expect(useDisclosureStore.getState().open['cost-breakdown']).toBe(false);
    });

    it('opens while locked without writing the store, then returns to the stored value', () => {
      const { rerender } = render(ui({ lockOpen: true }));
      const toggle = screen.getByRole('button', { name: 'Cost breakdown' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(useDisclosureStore.getState().open['cost-breakdown']).toBeUndefined();
      rerender(ui({ lockOpen: false }));
      expect(screen.getByRole('button', { name: 'Cost breakdown' })).toHaveAttribute('aria-expanded', 'false');
    });

    it('shows the view control only while open', () => {
      render(ui());
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Cost breakdown' }));
      expect(screen.getByRole('radio', { name: 'Type' })).toBeInTheDocument();
    });
  });
});
