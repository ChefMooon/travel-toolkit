import { isValidDateOnly } from '@/lib/dateOnly';
import type { SlotSort } from '@/store/slotSortStore';
import type { SaveSlot } from '@/store/types';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const date = (value: unknown) => (typeof value === 'string' && isValidDateOnly(value) ? value : '');
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Ascending, with missing ('') values after present ones. */
function missingLast(a: string, b: string, compare: (x: string, y: string) => number): number {
  if (a && b) return compare(a, b);
  if (a) return -1;
  if (b) return 1;
  return 0;
}

/**
 * The slot indices in the order the cards should be drawn. Does not modify `slots`.
 * `manual` is the stored order. Other sorts put empty slots last, in stored order.
 */
export function getSlotOrder(slots: ReadonlyArray<SaveSlot | null>, sort: SlotSort, locale: string): number[] {
  const indices = slots.map((_, index) => index);
  if (sort === 'manual') return indices;
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });

  return indices.sort((a, b) => {
    const first = slots[a];
    const second = slots[b];
    if (!first || !second) {
      if (first) return -1;
      if (second) return 1;
      return a - b;
    }
    const byName = missingLast(text(first.tripName), text(second.tripName), (x, y) => collator.compare(x, y));
    if (sort === 'name') return byName || a - b;

    const firstStart = date(first.data.tripStartDate);
    const secondStart = date(second.data.tripStartDate);
    const byStart = missingLast(firstStart, secondStart, byCodeUnit);
    if (byStart) return byStart;
    const byEnd = byCodeUnit(date(first.data.tripEndDate) || firstStart, date(second.data.tripEndDate) || secondStart);
    return byEnd || byName || a - b;
  });
}
