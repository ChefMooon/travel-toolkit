import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@/i18n/format';
import type { ClientAmountLine, ClientSummary } from '@/features/trip/clientSummary';
import { formatDateRange, formatSheetDate } from './format';

/** Client-facing sheet. Receives only the client summary: no store, no costs, no markup. */
export default function ClientSheet({ summary, titleId }: { summary: ClientSummary; titleId: string }) {
  const { t } = useTranslation();
  const money = (amount: number) => formatCurrency(amount, summary.currency);
  const dates = formatDateRange(summary.startDate, summary.endDate);
  const { notes } = summary;
  const groupCount = summary.groups.length;
  const wide = groupCount > 4;

  const renderLine = (key: string, label: string, line: ClientAmountLine) => (
    <tr key={key}>
      <th scope="row">{label}</th>
      {line.byGroup.map((g) => (
        <td key={g.coupleId}>{money(g.amount)}</td>
      ))}
      <td className="ps-total">{money(line.amount)}</td>
    </tr>
  );

  return (
    <article className={wide ? `print-sheet ps-wide${groupCount > 12 ? ' ps-many' : ''}` : 'print-sheet'} data-theme="light" data-testid="client-sheet" aria-labelledby={titleId}>
      <header className="ps-head">
        <h2 id={titleId} className="ps-title" dir="auto">{summary.tripName}</h2>
        <p className="ps-sub">{t('printClientTitle')}</p>
        {dates && <p className="ps-meta">{dates}</p>}
        <p className="ps-meta">{t('printPrepared', { date: formatSheetDate(notes.preparedOn) })}</p>
      </header>

      {summary.route.length > 0 && (
        <section>
          <h3 className="ps-h">{t('printRoute')}</h3>
          <p className="ps-route" dir="auto">{summary.route.join(' → ')}</p>
        </section>
      )}

      <section>
        <h3 className="ps-h">{t('printCostSummary')}</h3>
        <div className="ps-scroll">
          <table className="ps-table">
            <thead>
              <tr>
                <th scope="col">{t('printItem')}</th>
                {summary.groups.map((g) => (
                  <th key={g.coupleId} scope="col" dir="auto">{g.coupleName}</th>
                ))}
                <th scope="col">{t('printTotalColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.stops.map((s) => renderLine(s.key, s.label, s))}
              {summary.travel && renderLine('travel', t('printTravel'), summary.travel)}
              {summary.general && renderLine('general', t('printGeneral'), summary.general)}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t('tripTotal')}</th>
                {summary.groups.map((g) => (
                  <td key={g.coupleId}>{money(g.amount)}</td>
                ))}
                <td className="ps-total">{money(summary.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <footer className="ps-foot">
        <p>{t('printAmountsIn', { currency: summary.currency })}</p>
        {notes.ratesDate && <p>{t('printRatesAsOf', { date: formatSheetDate(notes.ratesDate) })}</p>}
      </footer>
    </article>
  );
}
