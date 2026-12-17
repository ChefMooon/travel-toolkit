import type { TripSnapshot } from '@/store/types';
import type { META_LABELS } from './constants';

export const XLSX_SCHEMA_VERSION = 3;

export type ExportSchema = 'single-sheet' | 'three-sheet';

export type ExportSource =
  | { type: 'active' }
  | { type: 'slot'; slotIndex: number };

export type FileNamePreset = 'tripId' | 'slotLabel' | 'tripName' | 'custom';

export interface ExportOptions {
  schema: ExportSchema;
  source: ExportSource;
  namePreset: FileNamePreset;
  customName?: string;
  slotLabel?: string;
  includeDate?: boolean;
}

export type ExportableSnapshot = TripSnapshot;

/** A stop row as read from a workbook; `key` is what `Where` cells refer to. */
export interface RawStop {
  key: string;
  label: string;
  code: string;
  arrive: unknown;
  depart: unknown;
}

/** Raw `Where` and `Date` cells for one cost row (parallel to the parsed costs). */
export interface RawCostLink {
  where: unknown;
  dateCell: unknown;
}

export type RawImport = Partial<ExportableSnapshot> & {
  schemaVersion?: number;
  identityHeaders?: string[];
  orphanedIdentity?: boolean;
  rawAssignmentIds?: unknown[];
  rawMeta?: Partial<Record<(typeof META_LABELS)[number], string>>;
  rawStops?: RawStop[];
  rawCostLinks?: RawCostLink[];
};

export interface ImportResult {
  snapshot: ExportableSnapshot;
  warnings: string[];
  /** Cost links that could not be resolved and became Unassigned. */
  droppedLinkCount: number;
}
