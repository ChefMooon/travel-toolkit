import { useMemo } from 'react';
import { Coins, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DisclosureRow from '@/components/DisclosureRow';
import Select from '@/components/Select/Select';
import { useDisclosure } from '@/store/disclosureStore';
import { useTripStore } from '@/store/tripStore';
import { CURRENCIES, CURRENCY_FLAGS, getTripCurrencies } from '@/store/types';

export default function ExtraCurrencies() {
  const { t } = useTranslation();
  const [open, setOpen] = useDisclosure('extra-currencies', false);
  const extraCurrencies = useTripStore((state) => state.extraCurrencies);
  const region = useTripStore((state) => state.region);
  const costs = useTripStore((state) => state.costs);
  const targetCurrency = useTripStore((state) => state.targetCurrency);
  const addExtraCurrency = useTripStore((state) => state.addExtraCurrency);
  const removeExtraCurrency = useTripStore((state) => state.removeExtraCurrency);
  const tripCurrencies = useMemo(
    () => getTripCurrencies({ region, extraCurrencies, costs, targetCurrency }),
    [region, extraCurrencies, costs, targetCurrency]
  );
  const addable = CURRENCIES.filter((currency) => !tripCurrencies.includes(currency));

  const summary = extraCurrencies.length > 0 ? (
    <bdi dir="ltr" className="disclosure-summary">{extraCurrencies.join(', ')}</bdi>
  ) : (
    <span className="disclosure-summary">{t('extraCurrenciesSummaryNone')}</span>
  );

  return (
    <DisclosureRow
      title={t('extraCurrencies')}
      icon={Coins}
      info={t('extraCurrenciesHint')}
      open={open}
      onOpenChange={setOpen}
      status={open ? undefined : summary}
    >
      {extraCurrencies.length > 0 ? (
        <ul className="extra-currency-list">
          {extraCurrencies.map((currency) => {
            const inUse = costs.some((cost) => cost.currency.toUpperCase() === currency) ||
              targetCurrency.toUpperCase() === currency;
            const flag = CURRENCY_FLAGS[currency];

            return (
              <li key={currency} className="extra-currency-chip">
                {flag && <span aria-hidden="true">{flag}</span>}
                <span className="extra-currency-code">{currency}</span>
                <button
                  type="button"
                  className="extra-currency-remove"
                  aria-label={t('removeExtraCurrency', { currency })}
                  aria-disabled={inUse}
                  disabled={inUse}
                  title={inUse ? t('extraCurrencyInUse', { currency }) : undefined}
                  onClick={() => removeExtraCurrency(currency)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="extra-currencies-empty">{t('extraCurrenciesNone')}</p>
      )}
      {addable.length > 0 && (
        <div className="extra-currency-add">
          <Select
            options={['', ...addable]}
            value=""
            getOptionLabel={(value) => (value ? value : t('addExtraCurrency'))}
            aria-label={t('addExtraCurrency')}
            onChange={(value) => { if (value) addExtraCurrency(value); }}
          />
        </div>
      )}
    </DisclosureRow>
  );
}
