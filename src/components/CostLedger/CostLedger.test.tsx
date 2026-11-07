/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CostLedger from '@/components/CostLedger';
import type { CostEntry, Region } from '@/store/types';

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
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
}));

vi.mock('@dnd-kit/modifiers', () => ({
  restrictToVerticalAxis: vi.fn(),
}));

vi.mock('@/store/tripStore', () => ({
  useTripStore: vi.fn(),
}));

vi.mock('@/store/toastStore', () => ({
  useToastStore: vi.fn(),
  getSaveFailureCopy: vi.fn(() => ({
    type: 'error',
    title: 'Could not save',
    message: 'Save failed.',
  })),
}));

vi.mock('@/components/CostRow', () => ({
  default: ({
    cost,
    isSelected,
    onToggleSelect,
    onEdit,
    onDuplicate,
    onDelete,
    currencies,
  }: {
    cost: CostEntry;
    isSelected: boolean;
    onToggleSelect: () => void;
    onEdit: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    currencies: string[];
  }) => (
    <tr data-testid={`cost-row-${cost.id}`} data-currencies={currencies.join(',')}>
      <td>{cost.name}</td>
      <td>{isSelected ? 'selected' : 'unselected'}</td>
      <td><button onClick={onToggleSelect}>Toggle {cost.id}</button></td>
      <td><button onClick={onEdit}>Edit {cost.id}</button></td>
      <td><button onClick={onDuplicate}>Duplicate {cost.id}</button></td>
      <td><button onClick={onDelete}>Delete {cost.id}</button></td>
    </tr>
  ),
}));

vi.mock('@/components/EditRow', () => ({
  default: ({
    onSave,
    onCancel,
    defaultCurrency,
  }: {
    onSave: (data: {
      name: string;
      currency: string;
      value: number;
      markupOverride: number | null;
      splitType: 'shared' | 'subset' | 'individual';
      assignedCoupleIds: string[];
    }) => void;
    onCancel: () => void;
    defaultCurrency?: string;
  }) => (
    <tr data-testid="edit-row" data-default-currency={defaultCurrency}>
      <td>
        <button
          onClick={() =>
            onSave({
              name: 'Saved Cost',
              currency: 'USD',
              value: 100,
              markupOverride: null,
              splitType: 'shared',
              assignedCoupleIds: [],
            })
          }
        >
          Save Edit Row
        </button>
        <button
          onClick={() =>
            onSave({
              name: 'Grouped Cost',
              currency: 'USD',
              value: 130,
              markupOverride: null,
              splitType: 'subset',
              assignedCoupleIds: ['new-group-id'],
            })
          }
        >
          Save Edit Row With Group
        </button>
        <button onClick={onCancel}>Cancel Edit Row</button>
      </td>
    </tr>
  ),
}));

vi.mock('@/components/BulkActionBar', () => ({
  default: ({
    selectedCount,
    onApply,
    onDeleteSelected,
    onClear,
    bulkCurrency,
    onBulkCurrencyChange,
    currencies,
  }: {
    selectedCount: number;
    onApply: (currency: string) => void;
    onDeleteSelected: () => void;
    onClear: () => void;
    bulkCurrency: string;
    onBulkCurrencyChange: (currency: string) => void;
    currencies: string[];
  }) => (
    <div data-testid="bulk-bar">
      <span>Selected Count: {selectedCount}</span>
      <select
        aria-label="Bulk Currency"
        value={bulkCurrency}
        onChange={(e) => onBulkCurrencyChange(e.target.value)}
      >
        {currencies.map((currency) => (
          <option key={currency} value={currency}>{currency}</option>
        ))}
      </select>
      <button onClick={() => onApply(bulkCurrency)}>Apply Bulk</button>
      <button onClick={onDeleteSelected}>Delete Selected</button>
      <button onClick={onClear}>Clear Bulk</button>
    </div>
  ),
}));

import { useTripStore } from '@/store/tripStore';
import { getSaveFailureCopy, useToastStore } from '@/store/toastStore';
import { useSettingsStore } from '@/store/settingsStore';

const mockCosts: CostEntry[] = [
  {
    id: 'cost-2',
    name: 'Second',
    currency: 'USD',
    value: 20,
    markupOverride: null,
    splitType: 'shared',
    assignedCoupleIds: [],
    sortOrder: 1,
  },
  {
    id: 'cost-1',
    name: 'First',
    currency: 'USD',
    value: 10,
    markupOverride: null,
    splitType: 'shared',
    assignedCoupleIds: [],
    sortOrder: 0,
  },
];

const mockStoreState = {
  tripId: '123456',
  tripIdentityRevision: 0,
  region: 'Europe' as Region,
  targetCurrency: 'USD',
  extraCurrencies: [] as string[],
  costs: mockCosts,
  addCost: vi.fn(),
  duplicateCost: vi.fn(),
  editCost: vi.fn(),
  deleteCost: vi.fn(),
  deleteCosts: vi.fn(),
  reorderCosts: vi.fn(),
  bulkSetCurrency: vi.fn(),
};

const mockToastState = {
  pushToast: vi.fn(),
};

describe('CostLedger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.region = 'Europe';
    mockStoreState.targetCurrency = 'USD';
    mockStoreState.extraCurrencies = [];
    mockStoreState.tripId = '123456';
    mockStoreState.tripIdentityRevision = 0;
    useSettingsStore.setState({ preferredCurrency: 'USD', preferredRegion: null });
    mockStoreState.costs = [...mockCosts];

    (useTripStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)
    );

    (useToastStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockToastState) => unknown) => selector(mockToastState)
    );
  });

  it('FE-LED-001 renders costs sorted by sortOrder', () => {
    const { container } = render(<CostLedger />);
    const rows = container.querySelectorAll('tbody tr[data-testid^="cost-row-"]');

    expect(rows[0]).toHaveTextContent('First');
    expect(rows[1]).toHaveTextContent('Second');
  });

  it('names the ledger heading and all action column headers', () => {
    render(<CostLedger />);

    expect(screen.getByRole('heading', { name: 'Cost Ledger', level: 2 })).toBeInTheDocument();
    for (const name of ['Reorder cost', 'Select cost', 'Actions']) {
      expect(screen.getByRole('columnheader', { name })).toHaveAttribute('scope', 'col');
    }
  });

  it('renders a decorative header mark', () => {
    const { container } = render(<CostLedger />);
    const mark = container.querySelector('.section-art--ledger-mark');
    expect(mark).toBeInTheDocument();
    expect(mark).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the empty state only when there are no costs', () => {
    mockStoreState.costs = [];
    const { container, unmount } = render(<CostLedger />);
    expect(screen.getByTestId('ledger-empty-state')).toBeInTheDocument();
    expect(screen.getByText('No costs yet')).toBeInTheDocument();
    expect(container.querySelector('.section-art--ledger-empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Cost Entry/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    expect(screen.queryByTestId('ledger-empty-state')).not.toBeInTheDocument();
    unmount();

    mockStoreState.costs = [...mockCosts];
    render(<CostLedger />);
    expect(screen.queryByTestId('ledger-empty-state')).not.toBeInTheDocument();
  });

  it('FE-LED-002 adds a new cost via add flow', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row' }));

    expect(mockStoreState.addCost).toHaveBeenCalledWith({
      name: 'Saved Cost',
      currency: 'USD',
      value: 100,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [],
    });
  });

  it('FE-LED-003 edits an existing cost via edit flow', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row' }));

    expect(mockStoreState.editCost).toHaveBeenCalledWith('cost-1', {
      name: 'Saved Cost',
      currency: 'USD',
      value: 100,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [],
    });
  });

  it('FE-LED-004 deletes a cost after confirmation', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete cost-2' }));
    expect(screen.getByText('Delete this cost?')).toBeInTheDocument();
    expect(screen.getByRole('dialog').closest('.modal-bd')?.parentElement).toBe(document.body);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(mockStoreState.deleteCost).toHaveBeenCalledWith('cost-2');
  });

  it('duplicates the selected row through the store without changing bulk selection', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate cost-2' }));

    expect(mockStoreState.duplicateCost).toHaveBeenCalledWith('cost-2');
    expect(screen.getByText('Selected Count: 1')).toBeInTheDocument();
  });

  it('FE-LED-005 applies bulk currency to selected costs and clears selection', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle cost-1' }));
    expect(screen.getByText('Selected Count: 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Apply Bulk' }));

    expect(mockStoreState.bulkSetCurrency).toHaveBeenCalledWith(['cost-1'], 'EUR');
    expect(screen.getByText('Selected Count: 0')).toBeInTheDocument();
  });

  it('FE-LED-011 deletes selected costs after bulk confirmation and clears selection', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toggle cost-2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Selected' }));

    expect(screen.getByText('Delete selected costs?')).toBeInTheDocument();
    expect(screen.getByRole('dialog').closest('.modal-bd')?.parentElement).toBe(document.body);

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete Selected' })
    );

    expect(mockStoreState.deleteCosts).toHaveBeenCalledWith(['cost-1', 'cost-2']);
    expect(screen.getByText('Selected Count: 0')).toBeInTheDocument();
  });

  it('FE-LED-012 clear selection does not delete selected costs', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear Bulk' }));

    expect(mockStoreState.deleteCosts).not.toHaveBeenCalled();
    expect(screen.getByText('Selected Count: 0')).toBeInTheDocument();
  });

  it('FE-LED-010 resets bulk currency when region change invalidates current value', () => {
    const { rerender } = render(<CostLedger />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Bulk Currency' }), {
      target: { value: 'GBP' },
    });
    expect(screen.getByRole('combobox', { name: 'Bulk Currency' })).toHaveValue('GBP');

    mockStoreState.region = 'North America';
    rerender(<CostLedger />);

    expect(screen.getByRole('combobox', { name: 'Bulk Currency' })).toHaveValue('CAD');
  });

  it('offers a cross-region cost currency in the default currency dropdown', () => {
    mockStoreState.costs = [{ ...mockCosts[0]!, currency: 'JPY' }, mockCosts[1]!];
    render(<CostLedger />);

    expect(screen.getByTestId('cost-row-cost-2')).toHaveAttribute(
      'data-currencies',
      expect.stringContaining('JPY')
    );
    fireEvent.click(screen.getByTestId('default-entry-currency-select'));
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'JPY' })).toBeInTheDocument();
  });

  it('offers an extra currency and removes it when the extra is removed', () => {
    mockStoreState.extraCurrencies = ['JPY'];
    const { rerender } = render(<CostLedger />);

    expect(screen.getByTestId('cost-row-cost-2')).toHaveAttribute('data-currencies', expect.stringContaining('JPY'));
    fireEvent.click(screen.getByTestId('default-entry-currency-select'));
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'JPY' })).toBeInTheDocument();

    mockStoreState.extraCurrencies = [];
    rerender(<CostLedger />);
    expect(screen.getByTestId('cost-row-cost-2')).not.toHaveAttribute('data-currencies', expect.stringContaining('JPY'));
  });

  it('uses the regional default, permits a local choice, and resets it for a new trip or region', () => {
    useSettingsStore.setState({ preferredCurrency: 'GBP' });
    const { rerender } = render(<CostLedger />);
    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    expect(screen.getByTestId('edit-row')).toHaveAttribute('data-default-currency', 'EUR');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Edit Row' }));
    fireEvent.click(screen.getByLabelText('Default currency'));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'GBP' }));
    useSettingsStore.setState({ preferredCurrency: 'USD' });
    rerender(<CostLedger />);
    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    expect(screen.getByTestId('edit-row')).toHaveAttribute('data-default-currency', 'GBP');

    mockStoreState.tripId = '654321';
    mockStoreState.tripIdentityRevision += 1;
    rerender(<CostLedger />);
    expect(screen.getByTestId('edit-row')).toHaveAttribute('data-default-currency', 'EUR');
    mockStoreState.region = 'North America';
    rerender(<CostLedger />);
    expect(screen.getByTestId('edit-row')).toHaveAttribute('data-default-currency', 'CAD');
  });

  it('FE-LED-006 shows an error toast when adding a cost fails', () => {
    mockStoreState.addCost.mockImplementation(() => {
      throw new Error('Persist storage failed');
    });

    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row' }));

    expect(getSaveFailureCopy).toHaveBeenCalledWith(expect.any(Error), 'new');
    expect(mockToastState.pushToast).toHaveBeenCalledWith({
      type: 'error',
      title: 'Could not save',
      message: 'Save failed.',
    });
  });

  it('FE-LED-007 shows an error toast when editing a cost fails', () => {
    mockStoreState.editCost.mockImplementation(() => {
      throw new Error('Persist storage failed');
    });

    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row' }));

    expect(getSaveFailureCopy).toHaveBeenCalledWith(expect.any(Error), 'edit');
    expect(mockToastState.pushToast).toHaveBeenCalledWith({
      type: 'error',
      title: 'Could not save',
      message: 'Save failed.',
    });
  });

  it('shows an error toast when duplicating a cost fails', () => {
    const error = new Error('Persist storage failed');
    mockStoreState.duplicateCost.mockImplementation(() => {
      throw error;
    });

    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate cost-2' }));

    expect(getSaveFailureCopy).toHaveBeenCalledWith(error, 'new');
    expect(mockToastState.pushToast).toHaveBeenCalledWith({
      type: 'error',
      title: 'Could not save',
      message: 'Save failed.',
    });
  });

  it('FE-LED-008 propagates grouped payload when adding a new cost', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: /Add Cost Entry/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row With Group' }));

    expect(mockStoreState.addCost).toHaveBeenCalledWith({
      name: 'Grouped Cost',
      currency: 'USD',
      value: 130,
      markupOverride: null,
      splitType: 'subset',
      assignedCoupleIds: ['new-group-id'],
    });
  });

  it('FE-LED-009 propagates grouped payload when editing an existing cost', () => {
    render(<CostLedger />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit cost-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Edit Row With Group' }));

    expect(mockStoreState.editCost).toHaveBeenCalledWith('cost-1', {
      name: 'Grouped Cost',
      currency: 'USD',
      value: 130,
      markupOverride: null,
      splitType: 'subset',
      assignedCoupleIds: ['new-group-id'],
    });
  });
});
