import { useEffect, useId, useState } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Printer, X } from 'lucide-react';
import ModalShell from '@/components/Modal/ModalShell';
import SegmentedControl from '@/components/SegmentedControl';
import type { ClientSummary } from '@/features/trip/clientSummary';
import ClientSheet from './ClientSheet';
import InternalSheet, { type InternalPrintData } from './InternalSheet';
import { formatSheetDate } from './format';
import { acquirePrintLock } from './printLock';

export type { InternalPrintData };

type Mode = 'internal' | 'client';

export interface TripPrintViewProps {
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  internal: InternalPrintData;
  /** Null when no total is available; client printing is then disabled. */
  client: ClientSummary | null;
  /** Element made inert while open; defaults to #root. Must not contain the dialog. */
  appRoot?: HTMLElement | null;
}

/** Full-screen print preview. Only the selected sheet is rendered; everything else is screen-only. */
export default function TripPrintView({ onClose, returnFocusRef, internal, client, appRoot }: TripPrintViewProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const sheetTitleId = useId();
  const [mode, setMode] = useState<Mode>('internal');

  // Declared in this parent so its cleanup runs before ModalShell's focus return: inert is lifted first.
  useEffect(() => acquirePrintLock(appRoot), [appRoot]);

  const { breakdown, notes } = internal;
  const clientBlocked = mode === 'client' && client === null;
  const missing = breakdown.missingRateCurrencies;
  const excludedCount = breakdown.excludedCostIds.length;
  const rateNote = [
    notes.ratesDate
      ? t('printRatesAsOf', { date: formatSheetDate(notes.ratesDate) })
      : notes.ratesUndated
        ? t('printRatesUndated')
        : '',
    notes.ratesManual ? t('printRatesManual') : '',
  ].filter(Boolean).join(' ');

  return (
    <ModalShell
      onClose={onClose}
      labelledBy={titleId}
      className="print-view"
      overlayClassName="print-view-bd"
      returnFocusRef={returnFocusRef}
      initialFocus={(dialog) => dialog.querySelector<HTMLElement>('[data-print-action]')}
    >
      <div className="print-toolbar print-hide">
        <div className="print-toolbar-row">
          <h2 id={titleId} className="print-toolbar-title">{t('printDialogTitle')}</h2>
          <button type="button" className="print-close" onClick={onClose} aria-label={t('close')}>
            <X size={18} aria-hidden="true" focusable="false" />
          </button>
        </div>
        <div className="print-toolbar-row">
          <SegmentedControl<Mode>
            semantics="radio"
            size="sm"
            className="segmented-labelled"
            aria-label={t('printModeLabel')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'internal', label: t('printModeInternal') },
              { value: 'client', label: t('printModeClient') },
            ]}
          />
          <button
            type="button"
            className="print-action"
            data-print-action
            disabled={clientBlocked}
            aria-describedby={clientBlocked ? 'print-blocked-note' : undefined}
            onClick={() => window.print()}
          >
            <Printer size={15} aria-hidden="true" focusable="false" />
            {t('printSummary')}
          </button>
        </div>
        {clientBlocked && (
          <p id="print-blocked-note" className="print-note print-note-warn" data-testid="print-client-disabled">
            {t('printClientDisabled')}
          </p>
        )}
        <div className="print-preflight" data-testid="print-preflight">
          {breakdown.unassignedCount > 0 && (
            <p className="print-note" data-testid="print-unassigned">
              {t('printUnassignedNote', { count: breakdown.unassignedCount })}
            </p>
          )}
          {excludedCount > 0 && (
            <p className="print-note print-note-warn" data-testid="print-excluded">
              {t('printExcludedNote', { count: excludedCount })}
            </p>
          )}
          {missing.length > 0 && (
            <p className="print-note print-note-warn" data-testid="print-missing-rates">
              {t('printMissingRatesNote', { currencies: missing.join(', ') })}
            </p>
          )}
          {rateNote && <p className="print-note" data-testid="print-rate-note">{rateNote}</p>}
        </div>
      </div>

      {mode === 'internal' ? (
        <InternalSheet data={internal} titleId={sheetTitleId} />
      ) : client ? (
        <ClientSheet summary={client} titleId={sheetTitleId} />
      ) : null}
    </ModalShell>
  );
}
