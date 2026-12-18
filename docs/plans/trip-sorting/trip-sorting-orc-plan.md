---
name: trip-sorting
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: claude-sonnet-5-5/medium
implementer: claude sonnet/medium
dispatch: ctx_68049b3e0d8c
created: 2026-12-10
phases: 5/5
size: M
files: 19
plan_time: pending
plan_usage: pending
review: clean
reviewer: antigravity/gemini-4-hydrogen
review_rounds: 5
findings: 1
fixed: 0
dropped: 1
fix_cats: {}
fix_roots: {}
---

# Plan: trip-sorting

## Plan (approved)

> **Approved by the maintainer on 2026-12-10**, with all four recommended answers under "Product decisions".

### Summary

Add a **Sort: Manual | Name | Date** control to the Save Data Slots panel (the only place the app lists saved trips). Sorting changes only the order cards are drawn in; stored slot positions are never rewritten, so switching back to Manual always shows the user's own order. The choice is remembered on the device.

Alignment: **aligned, not in current strategy** (`VISION.md`: helps a traveller manage trip data they hold, no account, no data leaves the device; `STRATEGY.md` lists trip sorting under "Not now").

### How it works today (verified)

- "Trips" are the save slots in `src/store/saveSlotStore.ts`: a fixed array `slots` of length `MAX_SAVE_SLOTS` (3, `src/store/types.ts`), each `SaveSlot | null`. `labels` is a parallel array bound to the position.
- The array index **is** the stored order. `sortOrder` is always overwritten with the index (`normalizePersistedSlot`, `saveToSlot`, `swapSlots`); it is not an independent ordering.
- The only manual reordering is the card menu item **Move…**, which calls `swapSlots(a, b)`.
- `src/components/SaveDataPanel/SaveDataPanel.tsx` renders `slots.map((slot, slotIndex) => <SlotCard key={slotIndex} .../>)`. Every handler and ref is addressed by `slotIndex`, so drawing the cards in another order is safe.
- A trip has optional `data.tripStartDate` and `data.tripEndDate`, both `YYYY-MM-DD` or `''`. `normalizeTripDates` (`src/lib/tripDocument/dates.ts`) never keeps an end date without a start date. Old saves have neither.
- `slot.savedAt` is when the slot was saved. It is not the trip's date.

### Product decisions (decided by the maintainer, 2026-12-10)

| # | Question | Decided answer |
|---|---|---|
| Q1 | What does "Date" order by? | Trip **start date, earliest first**. Trips with no date come after all dated trips. |
| Q2 | Is the chosen sort remembered? | **Yes**, on this device, across panel openings and reloads. Default `manual`. |
| Q3 | What does **Move…** do while sorted by Name or Date? | It **switches the view to Manual** (and it stays Manual), then starts the move. |
| Q4 | Where do empty slots go in Name and Date views? | **After all saved trips.** In Manual they stay in their own positions. |

### Design decisions (closed)

1. **View only.** Never call `swapSlots`, never set `slots`, `labels` or `sortOrder` because of sorting. No change to the shape or `version` of `saveSlots`, `settings` or `trip` stores.
2. **New small store** `src/store/slotSortStore.ts`, id `slotSort`, key `travel-toolkit-slot-sort`, `version: 0`, scope `device-local`. A new store needs no migration and leaves existing persisted data untouched.
3. **Name order:** `Intl.Collator(activeLocale(), { sensitivity: 'base', numeric: true })` on the trimmed `slot.tripName` (so "amsterdam" = "Amsterdam", "Trip 2" < "Trip 10"). Blank names come after named trips. Ties: lower slot index first.
4. **Date order:** start date ascending; then end date ascending (a missing end date counts as equal to the start date); then name (rule 3); then slot index. A missing or invalid start date sorts after every valid one; those trips are ordered by name, then slot index.
5. **Sort uses the saved data** shown on the card, not unsaved edits of the live trip.
6. **Live re-sort.** The order is computed on every render, so renaming or saving a trip may move its card at once.
7. Slot labels, the "seat" stub and all button names stay with their slot, wherever the card is drawn.
8. The Export popover's source list stays in slot order.
9. No new dependency.

### UI spec

- **Source:** `docs/DESIGN.md`; web; plain CSS in `src/index.css`.
- **Tokens:** existing only. No new colors. Light and dark come from the existing tokens.
- **Components:** reuse `SegmentedControl` (`src/components/SegmentedControl`) with `semantics="radio"`, `className="segmented-field"` (44px high), three text options. Reuse the `.save-panel-kicker` class for the visible "Sort" label. No icons, no tooltip.
- **Layout:** one row, `.save-panel-sort`, as the **first child inside** the scrolling `.save-panel-list`, above the card list. It scrolls with the cards, so the fixed header and footer do not grow. Label and control sit on one line and wrap if needed. Control is at most 320px wide. Smallest check: 320x480 with no horizontal scroll and the footer fully visible.
- **States:** the selected option uses the control's existing selected style; hover and focus come from the component. The row is always shown, also with zero or one saved trip. No loading or error state.
- **Interaction:** Tab reaches the selected option; Left/Right/Up/Down/Home/End change the selection (built into the component). Focus stays on the control after a change. Choosing Name or Date during move mode cancels move mode. Pick-a-slot mode keeps working in any order.
- **Accessibility:** the radiogroup is named by the visible "Sort" label through `aria-labelledby`. WCAG 2.1 AA as in `docs/DESIGN.md` section 9.
- **Motion:** none added; cards jump to their new position.
- **Copy:** `Sort`, `Manual`, `Name`, `Date`.
- **Avoid:** side-tab accent borders, gradients, glassmorphism, nested cards, emoji as icons, decorative glows, card reorder animation.

### Overview

| Phase | Goal | Files | Steps | parallel_safe | Effort | Size |
|---|---|---:|---:|---|---|---|
| P1 | Remember the sort choice | 5 | 5 | no | low | M |
| P2 | Pure sort function | 2 | 2 | no | low | S |
| P3 | Interface strings | 5 | 2 | no | low | M |
| P4 | Sort control in the panel | 3 | 6 | no | medium | M |
| P5 | Docs and Edge check | 4 | 6 | no | low | M |

Size M · 5 phases · 19 files · 0 parallel_safe · longest chain P1 → P2 → P4 → P5 · risk low (view-only; no persisted data changes shape)

### Before P1

1. `git merge-base --is-ancestor 26fa065 HEAD` exits 0 (work on `dev` or a feature branch based on it, at or after `26fa065`).
2. `node_modules` was not installed when this plan was written: run `npm ci`.
3. Run `npm run typecheck` and `npm test -- --run` once. If anything fails before you edit, report it and stop.

Rules for every phase: do the phases in order; edit only the files the phase lists; do not commit, push, merge or release.

---

### P1: Remember the sort choice

depends_on: none · parallel_safe: no · effort: low

**Files**
- create `src/store/slotSortStore.ts`
- create `src/store/slotSortStore.test.ts`
- modify `src/store/persist/keys.ts`
- modify `src/store/persist/keys.test.ts` (ripple)
- modify `src/store/persist/storeScopes.test.ts` (ripple)

**Steps**

1. In `src/store/persist/keys.ts` add `| 'slotSort'` to the `StoreId` union (after `'disclosure'`), and add `slotSort: 'travel-toolkit-slot-sort',` to `STORAGE_KEYS` (after the `disclosure` line).
2. Create `src/store/slotSortStore.ts`:

```ts
import { createPersistedStore, readRecord, pickField } from '@/store/persist';

export const SLOT_SORTS = ['manual', 'name', 'date'] as const;
export type SlotSort = (typeof SLOT_SORTS)[number];

function isSlotSort(value: unknown): value is SlotSort {
  return SLOT_SORTS.includes(value as SlotSort);
}

interface SlotSortStore {
  sort: SlotSort;
  setSort: (sort: SlotSort) => void;
}

/** How the save panel orders its cards. A view preference only: slot positions are never rewritten. */
export const useSlotSortStore = createPersistedStore<SlotSortStore, { sort: SlotSort }>({
  id: 'slotSort',
  version: 0,
  scope: 'device-local',
  partialize: (state) => ({ sort: state.sort }),
  validate: (persisted, current) => {
    const { value, issues } = readRecord(persisted);
    const sort = pickField(value, 'sort', isSlotSort, current.sort, issues);
    return { value: { ...current, sort }, issues };
  },
}, (set) => ({
  sort: 'manual',
  setSort: (sort) => set({ sort }),
}));
```

3. Create `src/store/slotSortStore.test.ts`. Copy the setup pattern of `src/store/disclosureStore.test.ts` (clear `localStorage`, `useSlotSortStore.setState(useSlotSortStore.getInitialState(), true)`, `resetVersionedStorageSession()` after each test). Tests:
   - defaults to `'manual'`;
   - `setSort('date')` writes `{ state: { sort: 'date' }, version: 0 }` under key `travel-toolkit-slot-sort`;
   - rehydrating a stored `'name'` restores `'name'`;
   - rehydrating `{ state: { sort: 'bogus' }, version: 0 }` gives `'manual'`;
   - rehydrating the raw text `not json{` gives `'manual'` (mock `console.error`).
4. In `keys.test.ts` add `slotSort: 'travel-toolkit-slot-sort',` to the expected object and change "eight" to "nine" in the test title.
5. In `storeScopes.test.ts` import `useSlotSortStore` from `@/store/slotSortStore`, add it to the array, change `toHaveLength(8)` to `toHaveLength(9)`, and add `slotSort: 'device-local',` to the expected scopes.

**Acceptance**
- The five new tests pass; the key and scope tests pass.
- `git diff --stat` shows no change to `saveSlotStore.ts`, `settingsStore.ts` or `tripStore.ts`.

**Checks**
- `npm test -- --run src/store/slotSortStore.test.ts src/store/persist`
- `npm run typecheck`

docs: updated in P5.

---

### P2: Pure sort function

depends_on: P1 · parallel_safe: no · effort: low

**Files**
- create `src/components/SaveDataPanel/slotOrder.ts`
- create `src/components/SaveDataPanel/slotOrder.test.ts`

**Steps**

1. Create `slotOrder.ts`:

```ts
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
```

2. Create `slotOrder.test.ts` with this helper, then one `it` per case below (locale `'en-US'`):

```ts
const slot = (tripName: string, tripStartDate?: string, tripEndDate?: string) =>
  ({ tripName, data: { tripStartDate, tripEndDate } }) as unknown as SaveSlot;
```

| Case | Input slots (index order) | sort | Expected |
|---|---|---|---|
| manual is stored order | `[slot('B'), null, slot('A')]` | manual | `[0,1,2]` |
| name ignores case, empty last | `[null, slot('bali'), slot('Amsterdam')]` | name | `[2,1,0]` |
| name is numeric | `[slot('Trip 10'), slot('Trip 2')]` | name | `[1,0]` |
| blank name after named, before empty | `[null, slot('  '), slot('Zurich')]` | name | `[2,1,0]` |
| equal names keep slot order | `[slot('Rome'), slot('rome')]` | name | `[0,1]` |
| date earliest first | `[slot('A','2027-03-10'), slot('B','2027-01-05'), slot('C','2026-06-01')]` | date | `[2,1,0]` |
| no date after dated, before empty | `[null, slot('A'), slot('B','2027-01-05')]` | date | `[2,1,0]` |
| invalid date treated as no date | `[slot('A','2027-13-40'), slot('B','2027-01-05')]` | date | `[1,0]` |
| same start: earlier end first, no end = start | `[slot('A','2027-01-05','2027-01-20'), slot('B','2027-01-05','2027-01-09'), slot('C','2027-01-05')]` | date | `[2,1,0]` |
| same dates: by name | `[slot('B','2027-01-05'), slot('A','2027-01-05')]` | date | `[1,0]` |
| undated trips order by name | `[slot('Zurich'), slot('Bali')]` | date | `[1,0]` |
| input not modified | copy the array first, sort by name, then `expect(input).toEqual(copy)` | name | unchanged |

**Acceptance:** every row above is a passing test.

**Checks**
- `npm test -- --run src/components/SaveDataPanel/slotOrder.test.ts`
- `npm run typecheck`

docs: none.

---

### P3: Interface strings

depends_on: none · parallel_safe: no · effort: low

**Files**
- modify `src/i18n.ts`
- modify `src/i18n/locales/fr-FR.ts`, `fr-CA.ts`, `es-ES.ts`, `es-MX.ts`

**Steps**

1. In each file, find `activateToRename:` and add these four keys right after that entry, in the same object:

| Key | en (`src/i18n.ts`) | fr-FR | fr-CA | es-ES | es-MX |
|---|---|---|---|---|---|
| `slotSortLabel` | Sort | Trier | Trier | Ordenar | Ordenar |
| `slotSortManual` | Manual | Manuel | Manuel | Manual | Manual |
| `slotSortName` | Name | Nom | Nom | Nombre | Nombre |
| `slotSortDate` | Date | Date | Date | Fecha | Fecha |

2. Change nothing else on those lines.

**Acceptance:** all five catalogs have the four keys.

**Checks**
- `npm run i18n:check`
- `npm run typecheck`

docs: none.

---

### P4: Sort control in the panel (ui: yes)

depends_on: P1, P2, P3 · parallel_safe: no · effort: medium

**Files**
- modify `src/components/SaveDataPanel/SaveDataPanel.tsx`
- modify `src/index.css`
- modify `src/components/SaveDataPanel/SaveDataPanel.test.tsx`

**Steps** (all code changes are in `SaveDataPanelDialog` unless said otherwise)

1. Add imports:

```ts
import SegmentedControl from '@/components/SegmentedControl';
import { activeLocale } from '@/i18n/format';
import { useSlotSortStore, type SlotSort } from '@/store/slotSortStore';
import { getSlotOrder } from './slotOrder';
```

2. After the `renameSlotTrip` selector line add:

```ts
const sort = useSlotSortStore((s) => s.sort);
const setSort = useSlotSortStore((s) => s.setSort);
```

   Next to the other `useId()` calls add `const sortLabelId = useId();`.
3. In `enterMove`, add `setSort('manual');` as its first line and add `setSort` to its dependency array. Moving changes stored positions, so the user must see them.
4. After `exitMode` is defined add:

```ts
const handleSortChange = useCallback(
  (next: SlotSort) => {
    setSort(next);
    // A move only makes sense in stored order.
    if (next !== 'manual' && mode.type === 'move') dispatchMode({ type: 'browse' });
  },
  [dispatchMode, mode.type, setSort]
);
```

5. Just before the `return (` of the component add `const slotOrder = getSlotOrder(slots, sort, activeLocale());`. Then inside `<div ref={listRef} className="save-panel-list" ...>`:
   - add this as the first child, before `<SlotList>`:

```tsx
<div className="save-panel-sort">
  <span className="save-panel-kicker" id={sortLabelId}>{t('slotSortLabel')}</span>
  <SegmentedControl<SlotSort>
    semantics="radio"
    className="segmented-field"
    aria-labelledby={sortLabelId}
    value={sort}
    onChange={handleSortChange}
    options={[
      { value: 'manual', label: t('slotSortManual') },
      { value: 'name', label: t('slotSortName') },
      { value: 'date', label: t('slotSortDate') },
    ]}
  />
</div>
```

   - replace `{slots.map((slot, slotIndex) => {` with these two lines, and keep the rest of the callback (including `key={slotIndex}`) unchanged:

```tsx
{slotOrder.map((slotIndex) => {
  const slot = slots[slotIndex] ?? null;
```

6. In `src/index.css`, directly after the `.save-panel-list::-webkit-scrollbar-thumb { ... }` rule add:

```css
/* Sort row: scrolls with the cards, so the fixed header and footer never grow. */
.save-panel-sort {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding-block: 2px;
}
.save-panel-sort .segmented {
  flex: 1 1 220px;
  max-width: 320px;
}
```

**Tests** (in `SaveDataPanel.test.tsx`)

- Import `useSlotSortStore` and add `useSlotSortStore.setState({ sort: 'manual' });` to the top-level `beforeEach`.
- Add a `describe('sorting', ...)` inside the top-level `describe`. Its `beforeEach` saves `savedSnapshot` (name "Saved trip") to slot 0 with `tripStartDate: '2027-01-05'`, and `otherSnapshot` (name "Other trip") to slot 1 with `tripStartDate: '2027-03-10'`. Slot 2 stays empty. Helper:

```ts
const drawnOrder = () => Array.from(document.querySelectorAll('.slot-card'), (el) => el.getAttribute('data-slot-index'));
const pickSort = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
```

- Tests:
  1. `starts in manual order`: `drawnOrder()` is `['0','1','2']`; radio "Manual" is checked; a radiogroup named "Sort" exists.
  2. `sorts by name and restores manual order without writing slots`: keep `const before = useSaveSlotStore.getState().slots;`. Name → `['1','0','2']`. Date → `['0','1','2']`. Name, then Manual → `['0','1','2']`. `expect(useSaveSlotStore.getState().slots).toBe(before)`.
  3. `keeps a manual swap while another sort is selected`: call `useSaveSlotStore.getState().swapSlots(0, 2)` before rendering. Manual → `['0','1','2']` with slot 2 holding `savedSnapshot.tripId`. Name → `['1','2','0']`. Manual again → slot 2 still holds `savedSnapshot.tripId` and slot 0 is `null`.
  4. `remembers the sort after reopening`: render, pick Name, `unmount()`, render again → `['1','0','2']`.
  5. `Move switches to manual order`: pick Name, then `openMenu(0)` and click menuitem "Move…". Radio "Manual" is checked, order is `['0','1','2']`, and `card(1).getByRole('button', { name: 'Swap here with Slot 2' })` has focus.
  6. `choosing a sort cancels a move`: `openMenu(0)` → "Move…", then pick Name. No button matching `/Swap here/` remains.
  7. `follows a rename and keeps focus on the renamed trip`: pick Name; click `card(1).getByRole('button', { name: 'Other trip' })`; change the textbox "Trip name" to `Zurich`; press Enter. Order is `['0','1','2']` and `card(1).getByRole('button', { name: 'Zurich' })` has focus.
  8. `acts on the right slot when sorted`: pick Name; click `card(1).getByRole('button', { name: 'Load' })`; `useTripStore.getState().tripId` equals `otherSnapshot.tripId`.

**Acceptance**
- All eight new tests and all existing panel tests pass without editing existing test bodies.
- The "Sort" radiogroup is the first thing inside `.save-panel-list`; header and footer markup are unchanged.
- No hard-coded colors or text; nothing from the UI spec's Avoid line.

**Checks**
- `npm test -- --run src/components/SaveDataPanel src/components/TripToolbar src/components/Topbar`
- `npm run typecheck`

docs: updated in P5 (same uncommitted change).

---

### P5: Docs and Edge check (ui: yes)

depends_on: P4 · parallel_safe: no · effort: low

**Files**
- modify `docs/DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/data-sync-readiness.md`, `CHANGELOG.md`

**Steps**

1. `docs/DESIGN.md`: add this section just before `## 9. Accessibility Requirements`:

```md
### 8.13 Save Data Slots sorting

The save panel has a **Sort** row (`.save-panel-sort`, a `SegmentedControl` with radio semantics: Manual, Name, Date) at the top of its scrolling list.

- Sorting changes only the drawn order. Slot positions, labels and stored data never change.
- Manual is the stored order and the default. The choice is remembered on the device.
- Name is locale-aware, ignores case and compares numbers by value; unnamed trips follow named ones.
- Date is the trip start date, earliest first, then end date, then name; undated trips follow dated ones.
- Name and Date draw empty slots last.
- **Move…** switches to Manual first. Choosing Name or Date during a move cancels it.
```

2. `docs/ARCHITECTURE.md`, "Persisted stores" table: add after the `disclosureStore` row:
   `| `src/store/slotSortStore.ts` | `travel-toolkit-slot-sort` | How the save panel orders its cards (UI preference only; never rewrites slot positions) |`
3. `docs/data-sync-readiness.md`: change "All eight persisted stores" to "All nine persisted stores"; add the table row `| Slot sort (`slotSort`) | Device-local | `sort` view preference. |` after the Disclosure row; in the envelope versions sentence add `slot sort 0,` before "and consent 0".
4. `CHANGELOG.md`: if there is no `## [Unreleased]` section, add it above `## [1.6.1]`. Under it add:

```md
### Added

- Saved trips can be viewed in your own order, by name, or by trip start date. Sorting never changes where a trip is saved.
```

5. Run all the overall checks below.
6. Edge check (Edge only, never Chrome). Start `npm run dev -- --port 5199 --strictPort` in the background. Save the script below as `tmp-slot-sort-check.mjs` in the repo root, run `node tmp-slot-sort-check.mjs`, open the screenshots it writes to the system temp folder, then delete the script and stop the dev server.

```js
import { chromium } from 'playwright';
import os from 'node:os';
import path from 'node:path';

const trip = (tripId, tripName, tripStartDate) => ({ savedAt: '2026-12-01T00:00:00.000Z', data: { tripId, tripName, tripStartDate, tripEndDate: '', globalMarkup: 0, couples: [], nonPayingTravellers: [], costs: [], exchangeRates: [], region: 'Europe', targetCurrency: 'USD' } });
const seed = {
  'travel-toolkit-save-slots': { version: 0, state: { slots: [trip('100001', 'Zurich', '2027-03-10'), trip('100002', 'amsterdam', ''), trip('100003', 'Bali', '2027-01-05')], labels: ['Slot 1', 'Slot 2', 'Slot 3'] } },
  'travel-toolkit-consent-data': { version: 0, state: { consentChoice: 'rejected', analyticsConsent: false } },
  'travel-toolkit-settings-data': { version: 0, state: { themePreference: 'system', explicit: { themePreference: true } } },
};
const browser = await chromium.launch({ channel: 'msedge', headless: true });
let failed = false;
for (const [width, height] of [[320, 480], [390, 844], [1280, 800]]) {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme, locale: 'en-US' });
    await context.addInitScript((data) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
    }, seed);
    const page = await context.newPage();
    const open = async () => {
      await page.goto('http://localhost:5199/trip');
      await page.getByRole('button', { name: 'Open save slots' }).first().click();
      await page.locator('.slot-card').first().waitFor();
    };
    const order = () => page.locator('.slot-card').evaluateAll((els) => els.map((el) => el.dataset.slotIndex).join());
    const check = (label, actual, expected) => {
      if (actual !== expected) failed = true;
      console.log(`${width}x${height} ${colorScheme} ${label}: ${actual} (want ${expected})`);
    };
    await open();
    for (const [name, expected] of [['Manual', '0,1,2'], ['Name', '1,2,0'], ['Date', '2,0,1']]) {
      await page.getByRole('radio', { name }).click();
      check(name, await order(), expected);
      await page.screenshot({ path: path.join(os.tmpdir(), `slot-sort-${width}-${colorScheme}-${name}.png`) });
    }
    await open();
    check('Date after reload', await order(), '2,0,1');
    const fits = await page.locator('.save-panel-list').evaluate((el) => el.scrollWidth <= el.clientWidth);
    check('no horizontal scroll', String(fits), 'true');
    await context.close();
  }
}
await browser.close();
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
```

**Acceptance**
- The script prints `PASSED`.
- In the screenshots, at 320, 390 and 1280 wide, light and dark: the Sort row is readable, nothing overlaps, and the panel's footer buttons are fully visible.
- `git status --short` shows no `tmp-slot-sort-check.mjs`.

**Checks:** the overall checks below.

docs: this phase.

---

### Acceptance criteria (overall)

1. The save panel offers Manual, Name and Date; Manual is the default.
2. Name and Date order the cards as in design decisions 3 and 4.
3. After viewing Name or Date, Manual shows exactly the earlier slot positions, and the stored `travel-toolkit-save-slots` value has not been written by sorting.
4. The choice survives closing the panel and reloading.
5. Load, Save, Move, Copy, Clear, Rename and Export act on the card clicked, in every order.
6. Existing saved data loads unchanged.

### Checks (overall)

All must exit 0:

- `npm run typecheck`
- `npm test -- --run`
- `npm run i18n:check`
- `npm run build`

Plus the Edge check in P5.

### Manual checks (owner)

On a real phone: open Trip Cost → save slots → tap Name, Date, Manual, and confirm the control is comfortable to tap.

### Risks

- There are only 3 save slots, so sorting rearranges at most three cards. The design does not depend on the number.
- A card can move as soon as it is renamed in Name view (design decision 6).

### ADR candidates

None.

### Out of scope / do not touch

- `saveSlotStore.ts`, `tripStore.ts`, `settingsStore.ts`, trip file import/export.
- Drag-and-drop reordering, descending order or direction toggle, sorting by saved time.
- Export popover order, slot count, README screenshots (the home page does not change), `package.json` version, release notes.

## Run log
### 1. Implementer started (2026-12-18)
claude sonnet/medium, dispatch ctx_68049b3e0d8c, one phase per message; reviewer antigravity gemini-4-hydrogen. Note: STRATEGY.md line 24 defers trip sorting; plan approved by owner 2026-12-10, Captain Holt dispatched.
### 2. P1-P5 built, reviewed per phase, committed (2026-12-18)
Commits 0cb2a2b, b572b58, d6354bb, 037adc7, 65eec16. One review finding (P4 focus loss on reorder) dropped: not reproduced in real Edge (rename and save-triggered reorder both keep focus). Orc-phase-verifier browser check clean at 320x480 and 1280x800, light and dark. Full suite 166 files / 1889 tests, typecheck, i18n:check, build, git diff --check all pass.
<!-- run-log-end -->
