import { useId, useMemo, useState } from 'react';
import { ChevronDown, Info, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Select from '@/components/Select/Select';
import Tooltip from '@/components/Tooltip';
import { useTripStore } from '@/store/tripStore';
import { CURRENCIES, CURRENCY_FLAGS, getTripCurrencies } from '@/store/types';

export default function ExtraCurrencies() {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const contentId = useId();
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

  return (
    <section className="extra-currencies" aria-labelledby={headingId}>
      <div className="extra-currencies-title-row">
        <h3 id={headingId} className="extra-currencies-title">
          <button
            type="button"
            className="extra-currencies-toggle"
            aria-label={t('extraCurrencies')}
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded((isExpanded) => !isExpanded)}
          >
            <ChevronDown className="extra-currencies-chevron" size={16} aria-hidden="true" />
            {t('extraCurrencies')}
          </button>
        </h3>
        <Tooltip content={t('extraCurrenciesHint')} showOnClick>
          <button
            type="button"
            className="extra-currencies-info"
            aria-label={t('extraCurrenciesHint')}
          >
            <Info size={14} aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
      <div
        id={contentId}
        className={`extra-currencies-expand${expanded ? ' is-open' : ''}`}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="extra-currencies-expand-content">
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
        </div>
      </div>
    </section>
  );
}
