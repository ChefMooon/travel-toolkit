import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_STOP_CODE_LENGTH, MAX_STOP_LABEL_LENGTH } from '@/store/types';
import { nextActiveIndex } from '@/components/Popover/listNavigation';
import { loadAirportIndex, searchAirports, type AirportIndex, type AirportSuggestion } from '@/features/trip/airportSearch';

interface StopIdentityFieldsProps {
  idPrefix: string;
  label: string;
  code: string;
  onChange: (next: { label: string; code: string }) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
}

function countryName(displayNames: Intl.DisplayNames | null, country: string): string {
  try {
    return displayNames?.of(country) ?? country;
  } catch {
    return country;
  }
}

/** Label (with local airport/city suggestions; any text is allowed) and optional code inputs for a stop. */
export default function StopIdentityFields({ idPrefix, label, code, onChange, onSubmit, autoFocus }: StopIdentityFieldsProps) {
  const { t, i18n } = useTranslation();
  const [index, setIndex] = useState<AirportIndex | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const mounted = useRef(true);
  // The code last filled in by picking a suggestion, so clearing the name can clear it too (a typed code is kept).
  const autoCode = useRef('');
  const labelInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const listId = `${idPrefix}-suggestions`;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      globalThis.clearTimeout(closeTimer.current);
    };
  }, []);

  const suggestions = useMemo(() => (index && open ? searchAirports(index, label) : []), [index, open, label]);
  const displayNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([i18n.language], { type: 'region' });
    } catch {
      return null;
    }
  }, [i18n.language]);
  const expanded = open && suggestions.length > 0;

  const loadIndex = () => {
    loadAirportIndex().then((loaded) => { if (mounted.current) setIndex(loaded); }, () => undefined);
  };
  const close = () => { setOpen(false); setActiveIndex(-1); };

  const select = (option: AirportSuggestion) => {
    autoCode.current = option.kind === 'airport' ? option.code : '';
    if (option.kind === 'airport') onChange({ label: option.city || option.name, code: option.code });
    else onChange({ label: option.city, code: '' });
    close();
  };

  const handleLabelKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      loadIndex();
      setOpen(true);
      const { key } = event;
      // When the list is not open yet, count against what it will show once opened.
      const count = open ? suggestions.length : index ? searchAirports(index, label).length : 0;
      setActiveIndex((current) => nextActiveIndex(key, { current: open ? current : -1, count, allowNone: true }) ?? -1);
      return;
    }
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Enter') return;
    const active = expanded ? suggestions[activeIndex] : undefined;
    if (active) {
      event.preventDefault();
      select(active);
      return;
    }
    if (!onSubmit) return;
    event.preventDefault();
    onSubmit();
  };

  const labelChanged = (nextLabel: string) => {
    const dropAutoCode = nextLabel === '' && code !== '' && code === autoCode.current;
    if (dropAutoCode) autoCode.current = '';
    onChange({ label: nextLabel, code: dropAutoCode ? '' : code });
  };

  const submitOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || !onSubmit) return;
    event.preventDefault();
    onSubmit();
  };

  return (
    <div className="route-identity-fields">
      <div className="route-field route-field-label route-combobox">
        <label htmlFor={`${idPrefix}-label`}>{t('stopName')}</label>
        <div className="route-input-wrap">
        <input
          ref={labelInput}
          id={`${idPrefix}-label`}
          className="tool-input"
          type="text"
          value={label}
          maxLength={MAX_STOP_LABEL_LENGTH}
          autoFocus={autoFocus}
          autoComplete="off"
          role="combobox"
          aria-expanded={expanded}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={expanded && activeIndex >= 0 ? `${idPrefix}-option-${activeIndex}` : undefined}
          onChange={(event) => {
            labelChanged(event.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            globalThis.clearTimeout(closeTimer.current);
            loadIndex();
          }}
          onBlur={() => {
            closeTimer.current = globalThis.setTimeout(() => { if (mounted.current) close(); }, 100);
          }}
          onKeyDown={handleLabelKeyDown}
        />
        {label ? (
          <button
            type="button"
            className="route-input-clear"
            aria-label={t('clearField', { label: t('stopName').toLowerCase() })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { labelChanged(''); close(); labelInput.current?.focus(); }}
          ><X size={14} aria-hidden="true" /></button>
        ) : null}
        </div>
        {expanded ? (
          <ul id={listId} className="route-suggestion-list" role="listbox" aria-label={t('stopSuggestions')}>
            {suggestions.map((option, optionIndex) => (
              <li
                key={option.kind === 'airport' ? option.code : `${option.city}|${option.country}`}
                id={`${idPrefix}-option-${optionIndex}`}
                role="option"
                aria-selected={optionIndex === activeIndex}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  className={`route-suggestion-btn${optionIndex === activeIndex ? ' is-active' : ''}`}
                  onMouseDown={(event) => { event.preventDefault(); select(option); }}
                >
                  {option.kind === 'airport' ? (
                    <>
                      <span>{option.name}</span>
                      <span className="route-suggestion-meta">{[option.code, option.city, countryName(displayNames, option.country)].filter(Boolean).join(' · ')}</span>
                    </>
                  ) : (
                    <>
                      <span>{option.city}</span>
                      <span className="route-suggestion-meta">{countryName(displayNames, option.country)}</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="route-field route-field-code">
        <label htmlFor={`${idPrefix}-code`}>{t('stopCode')}</label>
        <div className="route-input-wrap">
        <input
          ref={codeInput}
          id={`${idPrefix}-code`}
          className="tool-input mono"
          type="text"
          value={code}
          maxLength={MAX_STOP_CODE_LENGTH}
          onChange={(event) => onChange({ label, code: event.target.value })}
          onKeyDown={submitOnEnter}
        />
        {code ? (
          <button
            type="button"
            className="route-input-clear"
            aria-label={t('clearField', { label: t('stopCode').toLowerCase() })}
            onClick={() => { autoCode.current = ''; onChange({ label, code: '' }); codeInput.current?.focus(); }}
          ><X size={14} aria-hidden="true" /></button>
        ) : null}
        </div>
      </div>
    </div>
  );
}
