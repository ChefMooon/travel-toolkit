import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import DisclosureRow from '@/components/DisclosureRow';

const topics = ['Split', 'Markup', 'Missing', 'Rates', 'Storage', 'Print'] as const;

/**
 * Short inline FAQ for Trip Cost. It sits below the page content on every tab, starts
 * closed and does not remember its state. The row renders the labelled region and its h2.
 */
export default function TripCostHelp() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <div className="trip-cost-help">
      <div className="card">
        <DisclosureRow title={t('tripCostHelpTitle')} headingLevel={2} open={open} onOpenChange={setOpen}>
          <div className="trip-cost-help-body">
            {topics.map((topic) => (
              <div key={topic} className="trip-cost-help-item">
                <h3 className="trip-cost-help-q">{t(`tripCostHelp${topic}Q`)}</h3>
                <p className="trip-cost-help-a">{t(`tripCostHelp${topic}A`)}</p>
              </div>
            ))}
          </div>
        </DisclosureRow>
      </div>
    </div>
  );
}
