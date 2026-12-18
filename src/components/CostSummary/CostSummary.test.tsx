/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CostSummary from '@/components/CostSummary';
import type { Couple, CostEntry, ExchangeRate, Stop } from '@/store/types';
import type { Region } from '@/store/types';

vi.mock('@/store/tripStore', () => ({
  useTripStore: vi.fn(),
}));

vi.mock('@/components/CoupleCard', () => ({
  default: ({ summary, share, duplicateOrdinal }: {
    summary: { coupleId: string; coupleName: string };
    share?: number;
    duplicateOrdinal?: number;
  }) => (
    <div data-testid="couple-card" data-share={share === undefined ? 'unavailable' : share} data-ordinal={duplicateOrdinal ?? 'none'}>
      {summary.coupleName}:{summary.coupleId}
    </div>
  ),
}));

vi.mock('@/features/currency/useTripRates', () => ({
  useTripRates: vi.fn(),
}));

import { useTripStore } from '@/store/tripStore';
import { useTripRates } from '@/features/currency/useTripRates';

const mockStoreState: {
  couples: Couple[];
  costs: CostEntry[];
  stops: Stop[];
  globalMarkup: number;
  exchangeRates: ExchangeRate[];
  region: Region;
  extraCurrencies: string[];
  targetCurrency: string;
  hydrateExchangeRates: ReturnType<typeof vi.fn>;
  setTargetCurrency: ReturnType<typeof vi.fn>;
} = {
  couples: [],
  costs: [],
  stops: [],
  globalMarkup: 66,
  exchangeRates: [],
  region: 'Europe',
  extraCurrencies: [],
  targetCurrency: 'USD',
  hydrateExchangeRates: vi.fn(),
  setTargetCurrency: vi.fn(),
};

describe('CostSummary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.couples = [];
    mockStoreState.costs = [];
    mockStoreState.globalMarkup = 66;
    mockStoreState.exchangeRates = [];
    mockStoreState.region = 'Europe';
    mockStoreState.extraCurrencies = [];
    mockStoreState.targetCurrency = 'USD';

    (useTripStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)
    );

    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: false,
      isError: false,
      data: null,
      refetch: vi.fn(),
    });
  });

  it('FE-SUM-001 renders empty state when no summary data exists', () => {
    render(<CostSummary />);

    expect(screen.getByRole('heading', { name: 'Cost Summary', level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Convert to' })).toBeInTheDocument();
    expect(screen.getByText('No summary yet')).toBeInTheDocument();
    expect(screen.getByText('Add groups and costs to see the breakdown')).toBeInTheDocument();
    expect(screen.queryByTestId('trip-total')).not.toBeInTheDocument();
  });

  it('renders a decorative header mark and SVG empty art instead of an emoji', () => {
    const { container } = render(<CostSummary />);
    const mark = container.querySelector('.section-art--summary-mark');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.empty-state-icon .section-art--summary-empty')).toBeInTheDocument();
    expect(container).not.toHaveTextContent('📊');
  });

  it('renders the combined group totals formatted in the selected target currency', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-usd',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
        sortOrder: 0,
      },
      {
        id: 'cost-eur',
        name: 'Dinner',
        currency: 'EUR',
        value: 40,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
        sortOrder: 1,
      },
    ];
    mockStoreState.globalMarkup = 0;
    mockStoreState.exchangeRates = [
      { currency: 'USD', rateToUSD: 1 },
      { currency: 'EUR', rateToUSD: 0.8 },
    ];
    mockStoreState.targetCurrency = 'EUR';

    render(<CostSummary />);

    expect(screen.getAllByTestId('couple-card')).toHaveLength(2);
    expect(screen.getByTestId('trip-total')).toHaveTextContent('Trip total€165.00');
    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-share')))
      .toEqual([String(125 / 165), String(40 / 165)]);
  });

  it('updates the derived trip total when the target currency changes and rerenders', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-usd',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
        sortOrder: 0,
      },
    ];
    mockStoreState.globalMarkup = 0;
    mockStoreState.exchangeRates = [
      { currency: 'USD', rateToUSD: 1 },
      { currency: 'EUR', rateToUSD: 0.8 },
    ];
    mockStoreState.targetCurrency = 'USD';

    const { rerender } = render(<CostSummary />);
    expect(screen.getByTestId('trip-total')).toHaveTextContent('Trip total$100.00');

    mockStoreState.targetCurrency = 'EUR';
    rerender(<CostSummary />);

    expect(screen.getByTestId('trip-total')).toHaveTextContent('Trip total€125.00');
  });

  it('shows a formatted zero trip total when groups have no costs', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];

    render(<CostSummary />);

    expect(screen.getByTestId('trip-total')).toHaveTextContent('Trip total$0.00');
    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-share')))
      .toEqual(['unavailable', 'unavailable']);
  });

  it('passes each group share as its fraction of the complete trip total', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-1',
        name: 'Hotel',
        currency: 'USD',
        value: 25,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
        sortOrder: 0,
      },
      {
        id: 'cost-2',
        name: 'Dinner',
        currency: 'USD',
        value: 75,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
        sortOrder: 1,
      },
    ];
    mockStoreState.globalMarkup = 0;

    render(<CostSummary />);

    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-share')))
      .toEqual(['0.25', '0.75']);
  });

  it('passes a zero share for a zero-total group when the trip total is nonzero', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-1',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
        sortOrder: 0,
      },
    ];
    mockStoreState.globalMarkup = 0;

    render(<CostSummary />);

    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-share')))
      .toEqual(['1', '0']);
  });

  it('withholds the trip total when any group total is unavailable', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-gbp',
        name: 'Train',
        currency: 'GBP',
        value: 100,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
        sortOrder: 0,
      },
      {
        id: 'cost-usd',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
        sortOrder: 1,
      },
    ];
    mockStoreState.globalMarkup = 0;

    render(<CostSummary />);

    expect(screen.queryByTestId('trip-total')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-share')))
      .toEqual(['unavailable', 'unavailable']);
  });

  it('FE-SUM-002 renders group and currency counts in the header', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-1',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'shared',
        assignedCoupleIds: [],
        sortOrder: 0,
      },
      {
        id: 'cost-2',
        name: 'Dinner',
        currency: 'EUR',
        value: 50,
        markupOverride: null,
        splitType: 'shared',
        assignedCoupleIds: [],
        sortOrder: 1,
      },
    ];

    render(<CostSummary />);

    expect(screen.getByText(/2 groups/i)).toBeInTheDocument();
    expect(screen.getByText(/2 currencies/i)).toBeInTheDocument();
  });

  it('FE-SUM-003 renders one CoupleCard for each couple summary', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
    ];
    mockStoreState.costs = [
      {
        id: 'cost-1',
        name: 'Hotel',
        currency: 'USD',
        value: 100,
        markupOverride: null,
        splitType: 'shared',
        assignedCoupleIds: [],
        sortOrder: 0,
      },
    ];

    render(<CostSummary />);

    const cards = screen.getAllByTestId('couple-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByText('Group 1:c1')).toBeInTheDocument();
    expect(screen.getByText('Group 2:c2')).toBeInTheDocument();
  });

  it('numbers only groups that share a name so their toggles can be told apart', () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Smith', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
      { id: 'c2', name: 'Jones', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
      { id: 'c3', name: ' smith ', colorIndex: 3, iconIndex: 3, sortOrder: 2 },
    ];
    mockStoreState.costs = [{ id: 'cost-1', name: 'Hotel', currency: 'USD', value: 100, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: 0 }];
    render(<CostSummary />);
    expect(screen.getAllByTestId('couple-card').map((card) => card.getAttribute('data-ordinal'))).toEqual(['1', 'none', '2']);
  });

  it('FE-SUM-004 separates the source link and exposes the rates disclosure relationship', () => {
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: false,
      isError: false,
      data: { rates: {}, updatedAt: '2026-03-26', fetchedAt: new Date().toISOString() },
      refetch: vi.fn(),
    });
    render(<CostSummary />);
    expect(screen.getByTestId('rates-disclaimer')).toBeInTheDocument();

    const disclosure = screen.getByRole('button', { name: 'Rates sourced from' });
    const sourceLink = screen.getByRole('link', { name: 'Frankfurter' });
    const details = document.getElementById('rates-details');
    expect(sourceLink.closest('button')).toBeNull();
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(disclosure).toHaveAttribute('aria-controls', 'rates-details');
    expect(details).toHaveAttribute('hidden');

    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(details).not.toHaveAttribute('hidden');
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(details).toHaveAttribute('hidden');
  });

  it('FE-SUM-005 target currency dropdown triggers setTargetCurrency', () => {
    render(<CostSummary />);
    const select = screen.getByTestId('target-currency-select');
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: 'EUR' }));
    expect(mockStoreState.setTargetCurrency).toHaveBeenCalledWith('EUR');
  });

  it('includes a cross-region cost currency in live rates and the Convert to options', () => {
    mockStoreState.costs = [{
      id: 'cost-jpy',
      name: 'Hotel',
      currency: 'JPY',
      value: 1000,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [],
      sortOrder: 0,
    }];

    render(<CostSummary />);

    expect(useTripRates).toHaveBeenCalledWith(expect.arrayContaining(['JPY']));
    fireEvent.click(screen.getByTestId('target-currency-select'));
    expect(screen.getByRole('option', { name: 'JPY' })).toBeInTheDocument();
  });

  it('includes an extra currency in live rates and the Convert to options', () => {
    mockStoreState.extraCurrencies = ['JPY'];
    const { rerender } = render(<CostSummary />);

    expect(useTripRates).toHaveBeenCalledWith(expect.arrayContaining(['JPY']));
    fireEvent.click(screen.getByTestId('target-currency-select'));
    expect(screen.getByRole('option', { name: 'JPY' })).toBeInTheDocument();

    mockStoreState.extraCurrencies = [];
    rerender(<CostSummary />);
    expect(useTripRates).toHaveBeenLastCalledWith(expect.not.arrayContaining(['JPY']));
  });

  it('hydrates a JPY cost with live rates and shows its total in the trip currency', async () => {
    mockStoreState.couples = [
      { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
    ];
    mockStoreState.costs = [{
      id: 'cost-jpy',
      name: 'Tokyo hotel',
      currency: 'JPY',
      value: 1500,
      markupOverride: null,
      splitType: 'individual',
      assignedCoupleIds: ['c1'],
      sortOrder: 0,
    }];
    mockStoreState.extraCurrencies = ['JPY'];
    mockStoreState.globalMarkup = 0;
    mockStoreState.exchangeRates = [
      { currency: 'USD', rateToUSD: 1 },
      { currency: 'EUR', rateToUSD: 0.8 },
    ];
    mockStoreState.targetCurrency = 'EUR';
    mockStoreState.hydrateExchangeRates.mockImplementationOnce((refresh: { rates: Record<string, number> }) => {
      mockStoreState.exchangeRates = [
        ...mockStoreState.exchangeRates,
        { currency: 'JPY', rateToUSD: 1 / refresh.rates.JPY! },
      ];
    });
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: false,
      isError: false,
      data: { rates: { EUR: 0.8, JPY: 150 }, updatedAt: '2026-03-26', fetchedAt: new Date().toISOString() },
      refetch: vi.fn(),
    });

    const { rerender } = render(<CostSummary />);
    await waitFor(() => expect(mockStoreState.hydrateExchangeRates).toHaveBeenCalledWith(expect.objectContaining({ rates: { EUR: 0.8, JPY: 150 } })));
    rerender(<CostSummary />);

    expect(useTripRates).toHaveBeenCalledWith(expect.arrayContaining(['JPY']));
    expect(screen.getByTestId('trip-total')).toHaveTextContent('Trip total€12.50');
  });

  it('FE-SUM-006 hydrateExchangeRates is called when query data arrives', async () => {
    const rates = { EUR: 0.91, GBP: 0.77 };
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: false,
      isError: false,
      data: { rates, updatedAt: '2026-03-26', fetchedAt: new Date().toISOString() },
      refetch: vi.fn(),
    });
    render(<CostSummary />);
    expect(mockStoreState.hydrateExchangeRates).toHaveBeenCalledWith(expect.objectContaining({ rates }));
  });

  it('passes the whole query data to hydrateExchangeRates', async () => {
    const data = { rates: { EUR: 0.91 }, updatedAt: '2026-03-26', fetchedAt: '2026-03-27T12:00:00.000Z' };
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({ isPending: false, isError: false, data, refetch: vi.fn() });
    render(<CostSummary />);
    await waitFor(() => expect(mockStoreState.hydrateExchangeRates).toHaveBeenCalledWith(data));
  });

  it('FE-SUM-007 loading indicator renders while useTripRates is pending', () => {
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: true,
      isError: false,
      data: null,
      refetch: vi.fn(),
    });
    render(<CostSummary />);
    expect(screen.getByTestId('rates-loading')).toBeInTheDocument();
  });

  it('FE-SUM-008 inline error and Retry button render when useTripRates errors', () => {
    const refetch = vi.fn();
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
      isPending: false,
      isError: true,
      data: null,
      refetch,
    });
    render(<CostSummary />);
    expect(screen.getByTestId('rates-error')).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Retry'));
    expect(refetch).toHaveBeenCalled();
  });
});
