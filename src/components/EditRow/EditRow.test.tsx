/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import EditRow from '@/components/EditRow';
import { getColorThemeValue, type Couple, type CostEntry, type Region } from '@/store/types';

vi.mock('@/store/tripStore', () => ({
  useTripStore: vi.fn(),
}));

vi.mock('@/store/toastStore', () => ({
  useToastStore: vi.fn(),
}));

import { useTripStore } from '@/store/tripStore';
import { useToastStore } from '@/store/toastStore';
import { useDraftStore } from '@/store/draftStore';

const mockCouples: Couple[] = [
  { id: 'c1', name: 'Group 1', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
  { id: 'c2', name: 'Group 2', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
  { id: 'c3', name: 'Group 3', colorIndex: 3, iconIndex: 3, sortOrder: 2 },
];

const mockStoreState: {
  couples: Couple[];
  globalMarkup: number;
  region: Region;
  addCouple: ReturnType<typeof vi.fn>;
} = {
  couples: mockCouples,
  globalMarkup: 66,
  region: 'Europe',
  addCouple: vi.fn(() => 'c4'),
};

const mockToastState = {
  pushToast: vi.fn(),
};

const renderEditRow = (props?: Partial<React.ComponentProps<typeof EditRow>>) => {
  const onSave = vi.fn();
  const onCancel = vi.fn();

  const result = render(
    <table>
      <tbody>
        <EditRow
          onSave={onSave}
          onCancel={onCancel}
          currencies={['CAD', 'EUR', 'GBP', 'USD']}
          {...props}
        />
      </tbody>
    </table>
  );

  return { ...result, onSave, onCancel };
};

describe('EditRow', () => {
  it('lays the Where and Date fields out inline', () => {
    const { container } = renderEditRow();
    expect(container.querySelector('.edit-where > .cost-where.cost-where--inline')).not.toBeNull();
  });
  it('programmatically labels every form control and names the split group', () => {
    renderEditRow();

    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Currency')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Split' })).toBeInTheDocument();
    expect(screen.getByLabelText('Type')).toBeInTheDocument();
    expect(screen.getByLabelText('Custom markup percentage')).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useDraftStore.getState().setDraft('new-cost-entry', false);

    mockStoreState.couples = mockCouples;
    mockStoreState.globalMarkup = 66;
    mockStoreState.region = 'Europe';
    mockStoreState.addCouple = vi.fn(() => 'c4');

    (useTripStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)
    );

    (useToastStore as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (selector: (state: typeof mockToastState) => unknown) => selector(mockToastState)
    );
  });

  it('tracks only modified cost form drafts and clears the draft on unmount', () => {
    const view = renderEditRow();
    expect(useDraftStore.getState().dirtyDrafts).toBe(0);
    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), { target: { value: 'Dinner' } });
    expect(useDraftStore.getState().dirtyDrafts).toBe(1);
    view.unmount();
    expect(useDraftStore.getState().dirtyDrafts).toBe(0);
  });

  it('FE-EDT-001 saves a valid shared cost with global markup', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Dinner' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '123.45' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      name: 'Dinner',
       currency: 'EUR',
      value: 123.45,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [],
      type: null,
    });
  });

  it('preserves the complete add-cost payload for the ledger to add without changing the amount', () => {
    const { onSave } = renderEditRow({ defaultLocation: { kind: 'trip' } });

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dinner' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '123.45' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const expectedNewCost: Omit<CostEntry, 'id' | 'sortOrder'> = {
      name: 'Dinner',
      currency: 'EUR',
      value: 123.45,
      markupOverride: null,
      splitType: 'shared',
      assignedCoupleIds: [],
      type: null,
      location: { kind: 'trip' },
      date: '2026-12-03',
    };
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(expectedNewCost);
    expect(screen.getByLabelText('Amount')).toHaveAttribute('inputMode', 'decimal');
  });

  it('selects and clears a cost type in the editor before saving', () => {
    const { onSave } = renderEditRow();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dinner' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '10' } });
    const trigger = screen.getByLabelText('Type');
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: /Food/ }));
    expect(trigger).toHaveTextContent('Food');
    expect(trigger).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'food' }));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: /None/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ type: null }));
  });

  it('places the type menu above the control when there is little room below', () => {
    renderEditRow();
    const trigger = screen.getByLabelText('Type');
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      x: 100, y: 700, left: 100, right: 200, top: 700, bottom: 740, width: 100, height: 40, toJSON: () => ({}),
    });
    fireEvent.click(trigger);
    const menu = screen.getByRole('group', { name: 'Cost type' });
    expect(menu.style.top).toBe('auto');
    expect(menu.style.bottom).not.toBe('');
  });

  it('FE-EDT-002 does not save when required fields are invalid', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '-10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(mockToastState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'warning',
        title: 'Save blocked',
      })
    );
  });

  it('FE-EDT-003 requires assignment when split type is subset', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Museum' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Subset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(mockToastState.pushToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'warning',
        title: 'Save blocked',
      })
    );
  });

  it('FE-EDT-004 keeps only first assigned group for individual split when multiple are preset', () => {
    const { onSave } = renderEditRow({
      initial: {
        id: 'cost-1',
        name: 'Taxi',
        currency: 'USD',
        value: 30,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c2', 'c1'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
      })
    );
  });

  it('FE-EDT-005 saves custom markup when global markup is disabled', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Brunch' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '88' },
    });

    const useGlobalCheckbox = screen.getByRole('checkbox', {
      name: /Use global markup/i,
    });
    fireEvent.click(useGlobalCheckbox);

    const markupInput = screen.getByPlaceholderText('0');
    fireEvent.change(markupInput, { target: { value: '12.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        markupOverride: 12.5,
      })
    );
  });

  it('FE-EDT-006 reset button restores global markup mode', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Boat' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '20' },
    });

    fireEvent.click(screen.getByRole('checkbox', { name: /Use global markup/i }));
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        markupOverride: null,
      })
    );
  });

  it('FE-EDT-007 shows region-filtered currency options plus always available currencies', () => {
    mockStoreState.region = 'Europe';
    renderEditRow();

    const currencySelect = screen.getByRole('combobox', { name: 'Currency' });
    fireEvent.click(currencySelect);
    const options = Array.from(screen.getByRole('listbox').querySelectorAll('[role="option"]')).map(
      (option) => option.textContent
    );

    expect(options).toEqual(['CAD', 'EUR', 'GBP', 'USD']);
  });

  it('FE-EDT-008 calls onCancel when cancel button is clicked', () => {
    const { onCancel } = renderEditRow();
    const cancelButton = screen.getByRole('button', { name: 'Cancel editing cost' });
    fireEvent.focus(cancelButton);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Discard changes and close this editor');
    fireEvent.click(cancelButton);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('FE-EDT-009 creates and assigns a new group from solo split modal', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Taxi' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '25' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Solo' }));
    fireEvent.click(screen.getByRole('button', { name: /Create Group/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(mockStoreState.addCouple).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'individual',
        assignedCoupleIds: ['c4'],
      })
    );
  });

  it('FE-EDT-010 auto-resets to shared when closing subset modal with no selections', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Activity' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '40' },
    });

    // Open subset modal
    fireEvent.click(screen.getByRole('button', { name: 'Subset' }));

    // Close modal without selecting any groups (click the X button or backdrop)
    const closeButton = screen.getByLabelText('Close');
    fireEvent.click(closeButton);

    // Verify split type auto-resets to 'shared'
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'shared',
        assignedCoupleIds: [],
      })
    );
  });

  it('FE-EDT-011 auto-resets to shared when closing individual modal with no selections', () => {
    const { onSave } = renderEditRow();

    fireEvent.change(screen.getByPlaceholderText('e.g. Hotel Night 1'), {
      target: { value: 'Transportation' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '35' },
    });

    // Open individual modal
    fireEvent.click(screen.getByRole('button', { name: 'Solo' }));

    // Close modal without selecting any groups
    const closeButton = screen.getByLabelText('Close');
    fireEvent.click(closeButton);

    // Verify split type auto-resets to 'shared'
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'shared',
        assignedCoupleIds: [],
      })
    );
  });

  it('FE-EDT-012 preserves subset assignment when selections are made before closing modal', () => {
    const { onSave } = renderEditRow({
      initial: {
        id: 'cost-1',
        name: 'Shared Activity',
        currency: 'USD',
        value: 60,
        markupOverride: null,
        splitType: 'subset',
        assignedCoupleIds: ['c1', 'c2'],
      },
    });

    // With pre-assigned couples, verify split type stays 'subset' on save
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'subset',
        assignedCoupleIds: expect.arrayContaining(['c1', 'c2']),
      })
    );
  });

  it('FE-EDT-013 renders color dots instead of count when couples are selected', () => {
    renderEditRow({
      initial: {
        id: 'cost-1',
        name: 'Meal',
        currency: 'EUR',
        value: 50,
        markupOverride: null,
        splitType: 'subset',
        assignedCoupleIds: ['c1', 'c2'],
      },
    });

    const selectButton = screen.getByRole('button', { name: 'Change included groups' });

    expect(selectButton).toHaveClass('with-dots');

    const dots = selectButton.querySelectorAll('.who-dot');
    expect(dots).toHaveLength(2);

    expect(dots[0]).toHaveStyle({ backgroundColor: getColorThemeValue(1, 'light') });
    expect(dots[1]).toHaveStyle({ backgroundColor: getColorThemeValue(2, 'light') });

    expect(selectButton).not.toHaveAttribute('title');
    fireEvent.focus(selectButton);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Group 1, Group 2');
  });

  it('FE-EDT-014 reverts to solo when subset modal is dismissed after switching from solo', () => {
    const { onSave } = renderEditRow({
      initial: {
        id: 'cost-2',
        name: 'Cab',
        currency: 'USD',
        value: 18,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Subset' }));
    fireEvent.click(screen.getByLabelText('Close'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'individual',
        assignedCoupleIds: ['c2'],
      })
    );
  });

  it('FE-EDT-015 reverts to solo when confirming subset with only one selected group after switching from solo', () => {
    const { onSave } = renderEditRow({
      initial: {
        id: 'cost-3',
        name: 'Snack',
        currency: 'USD',
        value: 12,
        markupOverride: null,
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Subset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        splitType: 'individual',
        assignedCoupleIds: ['c1'],
      })
    );
  });
});
