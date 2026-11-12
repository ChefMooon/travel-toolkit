import type { ExportableSnapshot } from './types';
import { META_LABELS } from './constants';

/** Build the identity and rate provenance rows shared by both workbook layouts. */
export function buildMetaRows(snapshot: ExportableSnapshot): Array<[string, string | number]> {
  const meta = snapshot.meta;
  const latestRate = snapshot.exchangeRates
    .filter((rate) => rate.isOverridden !== true && typeof rate.fetchedAt === 'string')
    .reduce<(typeof snapshot.exchangeRates)[number] | undefined>(
      (latest, rate) => !latest || rate.fetchedAt! > latest.fetchedAt! ? rate : latest,
      undefined,
    );

  const values: Array<string | number> = [
    meta?.uuid ?? '',
    meta?.createdAt ?? '',
    meta?.updatedAt ?? '',
    meta?.revision ?? '',
    meta?.schemaVersion ?? '',
    meta?.forkedFrom ?? '',
    latestRate?.fetchedAt ?? '',
    latestRate?.source ?? '',
    latestRate?.asOf ?? '',
  ];

  return META_LABELS.map((label, index) => [label, values[index]!]);
}
