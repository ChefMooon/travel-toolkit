import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import Select from '@/components/Select/Select';
import { CUSTOM_OPTION, buildWhereOptions } from '@/components/CostLocationPicker';
import type { CostLocation, Stop } from '@/store/types';
import { useTranslation } from 'react-i18next';
import '@/i18n';

interface BulkActionBarProps {
  selectedCount: number;
  onApply: (currency: string) => void;
  onDeleteSelected: () => void;
  onClear: () => void;
  bulkCurrency: string;
  onBulkCurrencyChange: (currency: string) => void;
  currencies: string[];
  /** Route stops for the Where picker. The Where control shows only when onApplyLocation is given. */
  stops?: Stop[];
  onApplyLocation?: (location: CostLocation | undefined) => void;
}

const NO_STOPS: Stop[] = [];

export default function BulkActionBar({
  selectedCount,
  onApply,
  onDeleteSelected,
  onClear,
  bulkCurrency,
  onBulkCurrencyChange,
  currencies,
  stops = NO_STOPS,
  onApplyLocation,
}: BulkActionBarProps) {
  const { t } = useTranslation();
  const [whereValue, setWhereValue] = useState('unassigned');
  // Custom legs are not offered in bulk; adjacent legs are.
  const whereOptions = useMemo(
    () => buildWhereOptions(stops, undefined, t).filter((option) => option.value !== CUSTOM_OPTION),
    [stops, t]
  );
  const selectedWhere = whereOptions.find((option) => option.value === whereValue) ?? whereOptions[0]!;
  if (selectedCount === 0) return null;

  return (
    <div className="bulk-bar">
      <span className="bulk-count">{t('selectedCount', { count: selectedCount })}</span>
      <label className="bulk-label" htmlFor="bulk-currency-select">{t('bulkCurrency')}</label>
      <Select
        id="bulk-currency-select"
        className="bulk-sel"
        value={bulkCurrency}
        onChange={onBulkCurrencyChange}
        options={currencies}
      />
      <button type="button" className="bulk-apply" onClick={() => onApply(bulkCurrency)}>
        {t('apply')}
      </button>
      {onApplyLocation && (
        <div className="bulk-where">
          <label className="bulk-label" htmlFor="bulk-where-select">{t('bulkWhere')}</label>
          <Select
            id="bulk-where-select"
            className="bulk-sel"
            value={selectedWhere.value}
            onChange={setWhereValue}
            options={whereOptions.map((option) => option.value)}
            getOptionLabel={(value) => whereOptions.find((option) => option.value === value)?.label ?? value}
          />
          <button type="button" className="bulk-apply" onClick={() => onApplyLocation(selectedWhere.location)} aria-label={t('bulkApplyWhere')}>
            {t('apply')}
          </button>
        </div>
      )}
      <div className="bulk-bar-actions">
        <button type="button" className="bulk-delete" onClick={onDeleteSelected}>
          <Trash2 size={13} aria-hidden="true" />
          <span>{t('deleteSelected')}</span>
        </button>
        <button type="button" className="bulk-clear" onClick={onClear}>✕ {t('clear')}</button>
      </div>
    </div>
  );
}
