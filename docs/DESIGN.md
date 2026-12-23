# Travel Toolkit Design

## 1. Purpose

This document is the canonical design source of truth for the Travel Toolkit web application UI.

It defines:
- Visual language (color, typography, spacing, elevation, motion)
- Theme behavior (light and dark mode)
- Responsive layout and navigation rules
- Component behavior and interaction states
- Accessibility and error-state requirements for user-facing UI
- Recurring CSS and component patterns (tool cards, paper background, header translucency, scrollbars, page entrance motion, disclosure rows)

For product scope and business rules, refer to [Travel Toolkit PRD.md](./Travel%20Toolkit%20PRD.md). For technical implementation details, refer to [ARCHITECTURE.md](./ARCHITECTURE.md).

## 2. Scope and Source Hierarchy

This spec applies to all user-facing surfaces in the app, including the shared route shell and routed pages:
- Global shell, top bar, and navigation controls
- Landing page tool launcher
- Trip Cost setup, ledger, and summary flows
- Currency, timezone, and forecast tool pages
- Modals, toasts, and mobile navigation

Source precedence for design decisions:
1. This document (including the implementation patterns in Section 13)
2. Implemented design tokens and rules in [src/index.css](../src/index.css)
3. Component behavior in [src/components](../src/components)
4. Product constraints in [Travel Toolkit PRD.md](./Travel%20Toolkit%20PRD.md)

If implementation diverges from this document, update this document in the same change set as the UI update.

## 3. Product and UX Intent

The application helps travel groups split costs quickly without hidden calculations, and now also provides a tool-launcher home plus supporting travel tools. The design intent is:
- Trustworthy: users can always see markup, split mode, and allocation context
- Fast to edit: inline editing and one-screen workflows
- Calm but expressive: soft editorial palette, clear hierarchy, minimal clutter
- Mobile-first practical: complete task flow on small screens with no desktop-only actions

Terminology in current implementation uses Group and Child labels in several UI surfaces. This is acceptable as long as calculation behavior remains aligned to PRD paying-couple semantics.

## 4. Design Tokens

### 4.1 Core Semantic Tokens

Defined in [src/index.css](../src/index.css) under :root and theme selectors.

| Token | Light | Dark | Usage |
|---|---|---|---|
| --bg | #F7F3EA | #1A1918 | App background (warm paper in light) |
| --bg-2 | #F0EBDF | #24211F | Subtle raised surfaces |
| --bg-3 | #E7E1D3 | #2D2A27 | Active/hover fill |
| --surface | #FFFFFF | #211F1D | Modal and input base (cards use `--card-paper`) |
| --surface-2 | #F8F8F5 | #282522 | Nested surfaces (option-row hover uses `--hover-bg`) |
| --border | #E0DACB | #36322E | Primary borders |
| --border-2 | #CEC7B6 | #46413C | Secondary borders |
| --text | #2A2824 | #EEEAE6 | Primary text |
| --text-2 | #5E5A53 | #9E9B96 | Secondary text |
| --text-3 | #68635B | #A39F9B | Tertiary/label text |
| --accent | #C4737A | #C4737A | Primary action tone |
| --danger | #A34848 | #D98A8A | Destructive text and borders (meets AA contrast on both themes) |
| --danger-fill | #A34848 | #A34848 | Destructive fills carrying white text |
| --hover-bg | `--bg-2` | `--bg-3` | Option-row hover and active fills |
| --focus | #A14B53 | #D8979D | Keyboard focus ring (coral). One global `:where(...):focus-visible` rule draws a 2px solid outline with a 2px offset; individual elements override the offset and, in a few cases, the radius, colour, or box-shadow (`.grid-panel-item` and `.tool-card` keep a `--card-edge` ring; `.trip-id-pill` uses a border and box-shadow instead) |

Postcard tokens:

| Token | Light | Dark | Usage |
|---|---|---|---|
| --card-paper | #FFFDF8 | #221F1D | Postcard surface for tool cards, popovers, and settings/tools panels |
| --rule | #E4DCCB | #36322F | Hairline rules and panel borders on paper surfaces |
| --rule-2 | #D3CABA | #47423F | Stronger rule |
| --btn | #FBF8F1 | #23201E | Neutral control fill (top-bar trigger, theme selector) |
| --stamp-paper | #FFFDF8 | #E6DED0 | Paper color of the logo stamp |

Control tokens (shared by buttons, inputs, dropdown triggers, and pills):

| Token | Value | Usage |
|---|---|---|
| --control-border-width | 1.5px | Control border width |
| --control-border | `--rule-2` | Control border color |
| --control-bg | `--btn` | Control background |
| --control-radius | 12px | Standard control radius |
| --control-radius-pill | 999px | Pill control radius |
| --control-hover-border | `--text-3` | Neutral border on hover |

The shared `.rule-btn` class applies the control border, background, and radius, with the `--control-hover-border` hover on non-disabled buttons.

Per-tool color variables (`--card-edge`, `--card-icon`, `--card-icon-bg`) are set through the `[data-tool]` hook; see [13.1](#131-home-page-tool-cards).

Icon tone tokens:

| Token | Light | Dark | Usage |
|---|---|---|---|
| --tool-icon-filter | sepia-based filter | invert/sepia-based filter | Save-panel icon |

Theme-only semantic backgrounds:

| Token | Light | Dark | Usage |
|---|---|---|---|
| --markup-below | #FDE4E1 | #3D2626 | Markup warning state |
| --markup-equal | #FEF3D1 | #3D3A26 | Neutral/warning state |
| --markup-above | #E1F5E1 | #263D26 | Positive state |

### 4.2 Group Palette

Primary group colors (1-5) are implemented as CSS variables and soft/border variants. Additional selector colors (6-10) exist in [src/store/types.ts](../src/store/types.ts) for modal choice and theme-aware value mapping.

| Group | Light | Dark |
|---|---|---|
| 1 | #C4737A | #E89096 |
| 2 | #6A8F7A | #86B096 |
| 3 | #7B87BE | #98A8D9 |
| 4 | #C49A6A | #DFB885 |
| 5 | #9B7BB4 | #B89DCE |
| 6 | #44798A | #67AABC |
| 7 | #D8724C | #F4956D |
| 8 | #A8923E | #CCB85E |
| 9 | #2B4563 | #5A7DB8 |
| 10 | #8D627C | #B887A1 |

### 4.3 Typography

Declared families:
- Nunito: primary UI text
- Fraunces: modal/display headings
- JetBrains Mono: numeric and code-like values (currencies, totals, percentages)

All three are self-hosted through `@fontsource` packages imported in
[main.tsx](../src/main.tsx), with no external font requests. Only Nunito 400,
500, 600, 700 and 800 (no italic), Fraunces 700 (normal and italic) and
JetBrains Mono 400, 600, 700 and 800 are loaded; add the import before using
another weight or style.

A global `button { font-family: inherit; }` rule in
[index.css](../src/index.css) gives buttons the surrounding font; set another
family on the button's own class when it needs one.

Type roles:
- Card labels and metadata: uppercase, compact tracking, 10-11px
- Blog post card titles: Nunito, 22px, weight 800, line-height 1.3; linked
  titles use `--text` by default and transition to `--c3` on hover or keyboard
  focus, without an underline
- Body interface text: 12-14px
- Numeric emphasis (totals/amounts): mono, 11-19px depending on hierarchy

### 4.4 Spacing, Radius, and Elevation

Spacing rhythm is compact and dense for data-entry speed:
- Primary interior padding: 12, 16, 20, 24
- Pill and chip controls: `--control-radius-pill` (999px; renders identically to the former 22px radius for pills up to 44px tall)
- Card radius: 12-16px, modal radius: 16px (24px padding; `.split-modal` uses 20px)

Elevation tokens:
- --shadow-sm: low elevation for sticky top bar and subtle hovers
- --shadow: default card depth
- --shadow-lg: modal/overlay depth

Floating panels (select listbox, popovers, child picker, save-data dropdown, settings panel) share one surface: `--card-paper` background, 1px `--rule` border, 12px radius, and `--shadow-lg`.

### 4.5 Motion

Motion is minimal and purposeful:
- Section load stagger: fadeUp animation with small delays
- Modal open: pop scale animation (.22s)
- Toast entry: slide-down fade
- Hover transforms limited to tiny scale/translate shifts for affordance clarity

Animation should never block input and should remain under ~420ms for core UI transitions.

## 5. Theme System (Light and Dark)

### 5.1 Theme Behavior

Theme is controlled by data-theme on the html element.

Current behavior:
- Initial theme bootstraps before React mount via inline script in [index.html](../index.html), reading localStorage key travel-toolkit-trip-data
- Store theme state persists via Zustand in [src/store/tripStore.ts](../src/store/tripStore.ts)
- Toggling theme updates both store state and html[data-theme]
- Reset-trip keeps current theme, even while resetting trip data

### 5.2 Theme Control UX

The shared top bar includes a three-option segmented radio selector:
- System follows the operating system color preference
- Light and Dark set an explicit color preference
- The selected thumb tracks the chosen option; keyboard arrows and Home/End move among all three options
- The thumb uses `--accent-soft` with a `--topbar-accent` border
- Implemented with the shared `SegmentedControl` (see 8.9.1)

The toggle must always be visible in desktop and mobile top bar layouts on every route.

### 5.3 Theme Requirements for Future Changes

All new UI must:
- Use semantic CSS variables, not hardcoded colors
- Define readable text/background contrast in both themes
- Preserve focus visibility in both themes
- Avoid introducing light-only or dark-only component variants unless documented here

## 6. Responsive Design Specification

Breakpoints currently in use:
- Mobile: <= 479px
- Tablet: 480px-767px
- Desktop: >= 768px
- Large desktop composition: >= 1280px

Layout behavior:
- Landing page, currency, timezone, and forecast pages: single-column content flow on mobile and tablet, then compact stacked sections on desktop
- Trip Cost page: single-column content flow with persistent bottom tab navigation on mobile and tablet, single-column stacked sections on desktop, and a two-column layout with summary pinned to the right column on large desktop
- Global shell navigation is available on every route through the top bar grid launcher

Top bar behavior:
- <=479px: two-row top bar layout
- 480-767px: compact single-row
- >=768px: full single-row

Top-bar shared controls:
- The top bar is translucent over the paper background (80% `--bg` tint with a 10px blur applied on `::before`, never on the navbar itself, so the fixed popover backdrop is not clipped). It falls back to solid `--bg` without `backdrop-filter` support or under `prefers-reduced-transparency`
- Grid launcher trigger and theme selector use 44px minimum interactive targets, matching 12px outer corner radii, 1.5px neutral borders, and the `--btn` surface
- The grid launcher uses a dedicated four-cell Lucide grid glyph, separate from the tool icons; its stroke inherits theme-aware `currentColor`. While open it takes the current tool's colors (`--card-icon-bg` fill, `--card-edge` border, `--card-icon` glyph) via `data-tool` on the trigger, or the coral accent when no tool route is active. The settings trigger uses the coral accent while open
- The theme selector uses a segmented thumb with the same restrained coral accent for selected and hovered options; keyboard focus remains visibly outlined
- Both controls retain clear forced-colors styling; reduced-motion mode uses a discrete selected segment instead of the sliding thumb
- The grid trigger tooltip and focus behavior remain available, and the controls remain visible in desktop and mobile top bar layouts
- Tune the grid glyph size and stroke so its weight aligns with the refreshed tool icons; glyph dimensions are not a launcher sizing requirement

Ledger behavior:
- >700px: table layout
- <=700px: row-to-card transformation with 3-row internal grid

Touch requirements:
- Interactive controls target minimum 44px for touch contexts (hover:none rules)

## 7. Information Architecture and Flows

Primary screen structure on the Trip Cost page:
1. Top bar
2. Travelling party card (includes region selector above party card)
3. Cost ledger card
4. Cost summary card

Landing page structure:
1. Top bar
2. Tool launcher card grid

Tool page structure for currency, timezone, and forecast:
1. Top bar
2. Route-specific tool content

Mobile tab order on Trip Cost:
- Party
- Costs
- Summary

Core flows:
1. Configure trip metadata: set trip name, global markup, theme
2. Build travelling party: add groups, rename, reorder, set icon/color, add/remove children
3. Enter costs: create/edit/delete entries, assign split mode, apply markup override, set currency
4. Optimize bulk edits: multi-select ledger rows and bulk assign currency
5. Convert totals: enter exchange rates in summary cards and review USD totals
6. Start a new trip: review the active trip's save status, then save changes
   through Save Data Slots or start a new trip from its existing saved state

Workbook import failures use the existing localized error toast. Typed errors explain how to resolve ambiguous legacy group names or invalid schema 3 identity data; failures preserve the active trip and follow the shared toast announcement and dismissal behavior.

## 8. Component Behavior Specification

### 8.1 Top Bar

The shared top bar includes the logo, grid navigation button, and theme selector.

On the Trip Cost page, the top bar also includes a page-scoped toolbar with editable trip name, editable global markup, and New Trip button.

States:
- Grid button: idle, open, hover, and focus-visible states
- Theme selector: system, light, and dark selected states, with hover and focus-visible states
- Trip name field on Trip Cost: idle, focus, clear-action visible when focused and non-empty
- Global markup on Trip Cost: display mode, inline input mode, validation fallback to prior value on invalid blur
- New Trip on Trip Cost: opens a decision showing whether the active trip is
  already saved, has changes since its last save, or has no saved slot

New Trip flow:
1. The decision identifies the active trip's save status:
   - If the active snapshot exactly matches a saved slot, the dialog names that
     slot and states there are no unsaved changes. **Save & Start New Trip** is
     hidden because another save is unnecessary; **Start New Trip** resets the
     active trip without replacing the existing saved copy. **Cancel** leaves
     the trip intact.
   - If the active snapshot differs from a saved version with the same trip ID,
     the dialog identifies the unsaved changes and last saved slot.
   - If no slot contains the active trip, the dialog states that it has not
     been saved and indicates when it has unsaved changes.
2. When a save is needed, **Save & Start New Trip** closes the decision modal
   and opens the existing Save Data Slots manager. The two dialogs are not
   shown together. **Start Fresh Without Saving** remains the explicit
   destructive choice.
3. Saving to an empty slot publishes only after coordinated storage confirms the
   write. An occupied slot requires **Overwrite** and confirmation. Cancelling
   an overwrite or a rejected save leaves the active trip unchanged and the
   manager open.
4. After a successful save, the manager closes, the active trip resets, and one
   contextual **Saved and started new trip** success notification is shown.
5. Closing the manager without a successful save returns to the New Trip
   decision with the active trip intact. Closing the manager or cancelling that
   decision clears the one-shot continuation; saving and starting later
   requires choosing **Save & Start New Trip** again.
6. **Start Fresh Without Saving** resets only when explicitly selected and does
   not write to a save slot. The toolbar's ordinary **Save Data Slots** action
   opens the manager without a continuation; successful saves remain save-only.
7. Loading or successfully importing a trip in the manager cancels the pending
   continuation before replacing the active trip. If the current trip has
   unsaved changes, the existing replacement confirmation appears first. The
   manager stays open after replacement; later saves do not reset the
   replacement trip. Closing the manager returns to the New Trip decision,
   where a new continuation can be explicitly armed.

### 8.2 Grid Navigation Panel

The grid panel opens from the shared top bar and provides navigation to every route.

Behavior:
- Clicking the grid button toggles the panel open and closed
- Clicking outside closes the panel
- Navigating closes the panel
- On mobile it becomes a full-screen overlay
- On tablet and desktop it becomes an anchored dropdown panel
- Escape closes the panel
- The panel does not include a dedicated Close button; dismissal is via trigger toggle, backdrop, Escape, or route selection

Layout:
- The popover is a single-column list (`ul`) of all tools on a `--card-paper` surface with a `--rule` border
- Each row is a whole-link target: a 30px `ToolStamp` (row size) followed by the tool name
- The row for the current route carries `aria-current="page"`, a tinted background, a visible postmark, and a "Here" marker; it keeps a Highlight outline in forced-colors mode
- Tool icons use the shared Lucide React mapping in `src/lib/tools.ts`, rendered through `ToolStamp` (see [ToolStamp](#toolstamp))
- Row hover applies a `--hover-bg` fill; focus uses a 2px outline in the tool's `--card-edge`

Panel content:

The list renders every entry in `src/lib/tools.ts`:

| Lucide icon | Label | Route |
|---|---|---|
| Calculator | Trip Cost | /trip |
| ArrowLeftRight | Currency Converter | /currency |
| Clock | Timezone Tracker | /timezone |
| CloudSun | Destination Forecast | /forecast |

The Unit Converter (/units) and Travel Countdown (/countdown) rows follow the same pattern.

### 8.3 Landing Page

The landing page is the default entry route and acts as a tool launcher.

Layout:
- A hero header sits above the grid: the "Travel Toolkit" title with a dotted flight path (SVG route curve, origin dot, and plane) and a faint dotted world map (`world-dots.svg`) behind it. The map is decorative, fades out toward the bottom, and is hidden below 600px
- When the active locale provides a `travelToolkitSubtitle` translation (fr-CA: "Trousse de voyage"), a small uppercase subtitle sits directly below the title, outside the route box so the route geometry stays framed around the title alone. The subtitle line's height is always reserved (empty and `aria-hidden` in English) so the page doesn't shift when a translation loads or the language changes
- On load, the route draws once from the origin dot (about 0.9s, left-to-right clip reveal) and the plane then fades in with a small nudge along its heading. It plays once per visit, never loops, and is skipped entirely under `prefers-reduced-motion: reduce`, where the route and plane render fully drawn
- The subtitle is "Everything you need to plan the trip, in one place."; there is no call-to-action button in the hero
- Tool postcards use a responsive compact grid (220-244px columns) with centered alignment, followed by the latest blog post link

Each postcard includes:
- a 42px `ToolStamp` (tool icon)
- title
- short description (typically one to two lines)
- clear click target that navigates through the shared route system

Postcard treatment:
- `--card-paper` surface, 1.5px solid `--card-edge` border, 12px radius, and an inset dashed frame in a 30% tint of the edge color
- Colors come from the per-tool `data-tool` variables; the stamp is perforated and carries a postmark on hover or keyboard focus (see [ToolStamp](#toolstamp))
- Hover deepens the shadow and lifts the card 2px; keyboard focus outlines the whole link in the tool's edge color
- Reduced-motion preferences suppress lift, tilt, and postmark animation; forced-colors mode drops the frame and postmark and uses a 2px `CanvasText` border

### 8.4 Region Selector

Single-select dropdown controlling currency availability for entry and bulk actions.

Requirements:
- Must show all configured regions from store
- CAD and USD remain available as always-available currencies regardless of region

### 8.5 Travelling Party

Features:
- Add group
- Add child (disabled when no groups)
- Rename inline
- Reorder by drag handle
- Remove group with confirmation (also removes linked children)
- Edit icon and color via dedicated modals

Empty state appears when no groups exist.

### 8.6 Cost Ledger

Features:
- Sortable list (dnd-kit)
- Row select and bulk currency application
- Inline add row and edit row
- Split mode controls: All, Subset, Solo
- Split assignment modal for subset/solo assignment
- Delete confirmation modal

Markup behavior:
- Uses global markup by default
- Optional per-cost override with reset-to-global action
- At widths up to 767px, editable text controls in the add and edit rows use a 16px minimum font size to avoid browser focus zoom; the viewport remains zoomable

Validation on save (warning toast, no save):
- Missing name
- Invalid or negative amount
- Subset/Solo with no assignments

### 8.7 Split Assignment Modal

Modes:
- Subset: multi-select, requires at least one selection to confirm
- Solo: single-select, applies immediately

Behavioral rules:
- If subset/solo is closed with no assignments, split resets to shared
- Modal supports creating a new group inline and assigning it immediately

### 8.8 Cost Summary

Card per group with:
- Currency blocks and bucket totals (shared/subset/individual/subtotal)
- Exchange-rate input per currency
- USD equivalent per currency
- Grand total USD when conversion coverage allows

Empty state appears when no summary can be generated.

### 8.9 Modal System

Two modal styles:
- Standard modal: full emphasis for destructive confirmations
- Compact modal: smaller footprint for local actions

Accessibility behavior:
- Dialog role and aria-modal=true
- Focus trapped within dialog
- Escape closes modal
- Backdrop click cancels
- Escape is handled at the dialog level: it closes only the topmost dialog and requires focus inside it
- Focus trap skips disabled controls
- Background page scroll is locked while a modal is open

Implementation: `ModalShell` (`src/components/Modal`) provides the portal, backdrop, focus trap, scroll lock, and Escape handling for `Modal`, the timezone `ConfigModal`, `SplitAssignmentModal`, `IconChoiceModal`, `ColorChoiceModal`, and `ImportExportSettingsModal`. Its surface is `--card-paper` with a 16px radius, 24px padding (`.split-modal` uses 20px), and the .22s pop animation.

### 8.9.1 Shared Controls and Helpers

- `SegmentedControl` (`src/components/SegmentedControl`) replaces the former `.seg`/`.seg-btn`, `.forecast-view-toggle`, `.unit-measurement-options`, and `.theme-selector` markup. Semantics are `radio`, `native-radio`, or `pressed`. The Forecast daily-breakdown toggle is a 12px-radius container with a sliding pill, roving tabindex, and arrow-key navigation. Selected options use `--accent-soft`; unselected hover uses `--hover-bg`.
- `ToolPage` and `ToolStatus` (`src/components`) provide the shared tool page wrapper and status messages (`role="status"` or `role="alert"`, element ids preserved). Forecast and Currency status messages are announced to screen readers.
- `src/components/Popover` holds the positioning and list helpers (`placement.ts`, `usePopoverPosition`, `isInsideOwnedPortal`, `nextActiveIndex`) shared by Select, TimezoneSelect, CostTypePicker, DatePicker, Tooltip, SettingsMenu, and the Forecast search.
- **Clearable text inputs (required for new work):** every free-text input (search, name, code, date, and similar) must show an "X" clear button whenever it holds a value, and hide it when empty. The button is a real `<button type="button">` with a localized `aria-label` (`clearField` / `clearDate`), keeps a 44px hit area (a ~24px visible target with an invisible expanded hit area is fine), returns focus to the input after clearing, and does not steal focus or close an open suggestion list on press. Reuse the existing patterns: `DatePicker` (`.date-picker-clear`), the Forecast search (`.forecast-search-clear`), and the route fields (`.route-input-wrap` / `.route-input-clear`). Exempt: numeric steppers, selects, passwords, and inputs that must never be empty. When a field auto-fills a sibling field, clearing the source clears only the value it auto-filled, never one the user typed.

### 8.10 Toast Notifications

Toast variants:
- success
- warning
- error

Behavior:
- Auto-dismiss (default 4800ms)
- Manual dismiss button
- Aria-live politeness: error is assertive, others polite
- Repositioning by breakpoint to avoid overlap with sticky UI

### 8.11 Mobile Navigation

On the Trip Cost page only, the mobile navigation is visible only at <=767px as a fixed bottom nav.

Requirements:
- Three tabs map directly to party/costs/summary sections
- Active state uses accent color
- Must remain visible above content while preserving usable vertical space

Landing and tool pages use the shared top-bar grid navigation instead of bottom tabs.

### 8.12 Tool Page Requirements

The currency, timezone, and forecast pages must reuse the shared shell styling and keep their content in the same visual system as the rest of the app.

Requirements:
- Use semantic CSS variables and existing surface, spacing, and typography rules
- Keep focus visibility and keyboard interaction consistent with the rest of the app
- Provide clear loading, empty, success, and error states where data is fetched or searched
- Avoid introducing page-specific colors or alternative component chrome unless the design spec is updated in the same change set

Destination Forecast daily breakdown:
- Daily climate rows and single-day tabs represent actual requested UTC calendar dates (`YYYY-MM-DD` keys), so non-leap ranges never include February 29 and repeated month/day dates expand independently.
- Daily dates format in the active locale as short month and day within a single calendar year, and include the year when the selected range crosses calendar years. Event cards keep their separate month/day formatter.
- Ranges of 31 days or fewer render without pagination controls. Ranges over 31 days display a compact 31-day page bar (`.forecast-pagination`) at the top of the breakdown with 44px `.rule-btn` Previous/Next page buttons, the global `--focus` ring, and a centered localized `role="status"` day-range label (`--text-2`, `tabular-nums`) so controls do not shift or overflow at 320px or desktop. In Day view, Previous/Next day arrows step across page boundaries while keeping the horizontal chip strip bounded to the active page.
- Unavailable climate readings (missing observations, absent provider series, or absent baseline days) render localized accessible unavailable wording (`.forecast-value-unavailable`, `--text-2`, wrapping cleanly at 320px) across summary, table, expanded detail, single-day, high/low, and imperial views with no unit appended and no fabricated zeroes. True zero measurements stay numeric with their unit, summaries average over available days only, and precipitation does not choose a rain or snow label without supporting readings.

### 8.13 Save Data Slots sorting

The save panel has a **Sort** row (`.save-panel-sort`, a `SegmentedControl` with radio semantics: Manual, Name, Date) at the top of its scrolling list.

- Sorting changes only the drawn order. Slot positions, labels and stored data never change.
- Manual is the stored order and the default. The choice is remembered on the device.
- Name is locale-aware, ignores case and compares numbers by value; unnamed trips follow named ones.
- Date is the trip start date, earliest first, then end date, then name; undated trips follow dated ones.
- Name and Date draw empty slots last.
- **Move…** switches to Manual first. Choosing Name or Date during a move cancels it.

## 9. Accessibility Requirements

Target baseline: WCAG 2.1 AA for color contrast, keyboard access, and focus visibility.

Current required behaviors:
- All interactive controls are keyboard reachable
- Visible focus ring via --focus token and focus-visible selectors
- Modal focus trap, Escape support, and background scroll lock
- Notification region with aria-live announcements
- Minimum touch target sizing in non-hover environments
- No information conveyed by color alone for critical actions (labels/icons accompany color-coded chips)

Any new component must ship with:
- Keyboard interaction path
- Focus-visible state
- Screen-reader label/role coverage
- Light and dark theme validation

## 10. Error States and User Feedback

### 10.1 Save Validation Warnings

Warnings shown as toasts for blocked save attempts:
- Add a name before saving this cost entry.
- Enter a valid amount that is 0 or higher.
- Solo costs must include at least one group assignment.
- Subset costs must include at least one group assignment.

### 10.2 Storage and Persistence Failures

Error toasts normalized from runtime errors:
- Browser storage is full
- Browser storage blocked in context
- Generic localStorage/persistence failure
- Generic unexpected save failure

Explicit save, quick-save, copy, and save-before-replacement actions report success only after the
storage adapter confirms the write (or confirms durable equality). A failed write keeps the live
trip and panel controls available and shows the existing assertive error toast with a localized
Retry action. Retry repeats the same operation; replacement or reset follows only after a confirmed
write. Failure copy must not suggest refreshing, because the current trip may exist only in memory.
Failure toasts use the shared toast placement and focus treatment; do not add an overlay or
decorative alert for this state. Retry is one-shot and is invalidated when the panel closes, the trip
or target slot changes, or the user starts another operation.

### 10.3 Destructive Action Confirmation

Confirmation modal required for:
- Delete cost entry
- Remove group
- Start new trip reset

No destructive action may execute without explicit confirmation.

### 10.4 Save Data Slots and Import Feedback

- Saving a trip whose ID is already present in another slot shows a
  **Duplicate trip ID** warning and does not save or reset the trip.
- Loading an empty slot shows a **Slot is empty** warning. An unsupported saved
  format shows an **Unsupported save format** error; neither replaces the
  active trip.
- A failed import shows an **Import failed** error with the parser message, or
  “Could not read the file.” when no message is available. The active trip
  remains unchanged.
- A successful import with warnings shows **Imported with warnings**.
  Successful Load and Import replace the active trip and cancel any pending
  save-and-start continuation.
- Cancelling an overwrite is not an error: the manager remains open and neither
  the slot nor active trip is changed.
- A save that is waiting for cross-tab coordination stays unsaved until storage
  confirms the write. Navigation away from Trip Cost remains guarded while that
  write is pending or has failed; reload and close warnings use the browser's
  before-unload prompt and never attempt asynchronous writes during unload.
- A coordination conflict or unavailable Web Locks leaves the local edits and
  workbook export available. Show the shared assertive error toast with a
  specific explanation and retry action; never reload, overwrite, or fall back
  to an unlocked write automatically.

## 11. Logo, Iconography, and Imagery

Logo:
- The top bar logo is an inline SVG postage stamp (perforated `--stamp-paper` edge, coral gradient field, white "TT" monogram), rendered by the `Logo` component with a per-instance gradient id
- The former raster logo image is no longer used

App icons and browser chrome:
- `public/favicon.svg` and the 192/512 PNG app icons use the stamp mark; separate maskable 192/512 PNGs are declared with `purpose: "maskable"` in `manifest.json` (the standard icons use `purpose: "any"`)
- `public/brand/apple-touch-icon.png` is linked from `index.html`
- `theme-color` is set per scheme: #F7F3EA (light) and #1A1918 (dark). The manifest `theme_color` and `background_color` are #F7F3EA

Iconography:
- Lucide React icons used for utility controls and navigation
- Tool icons share the typed mapping in `src/lib/tools.ts` and are always rendered inside the shared `ToolStamp` component (decorative, `aria-hidden`); the stamp is reserved for tools
- Emoji icon set used for group identity selection

Imagery:
- No decorative photography system currently used
- Visual atmosphere created through tokenized colors, a warm paper background with a faint tiled grain (set on `html` only, scrolling with the page, no fixed attachment), postcard and stamp components, and the landing hero's dotted world map

## 12. Voice and Tone for UI Copy

Current UI language style:
- Plain and concise
- Action-first button labels
- Specific, non-technical error messages with clear recovery guidance

Standards:
- Use direct verbs for actions (Add, Remove, Delete, Reset)
- Avoid ambiguous labels
- Keep helper and error text short and outcome-oriented

## 13. Implementation Patterns

Recurring CSS and component patterns that must be applied consistently across the codebase. They refine the rules above; if a pattern here conflicts with an earlier section, the earlier section wins.

### 13.1 Home page tool cards

Tools are shown as postcards carrying a postage stamp. Rule: **stamps mean
tools.** The perforated stamp is reserved for tool identity (home cards, the
tools popover, the Trip Cost toolbar pill) and is not used as general
decoration.

#### Tool color

Each tool has a distinct accent inspired by the trip-cost group palette. The
complete named palette lives in [`COUPLE_COLORS`](../src/store/types.ts); the
first five Pressed Flowers colors also have CSS tokens near the top of
[`src/index.css`](../src/index.css). The card shades are contrast-adjusted
derivatives, not exact copies. Choose a recognizable palette hue that is
distinct from the existing tools, then tune it separately for each theme.

| Tool | Palette inspiration | `data-tool` |
|---|---|---|
| Trip Cost | Rose | `trip` (also the default) |
| Currency Converter | Sage | `currency` |
| Timezone Tracker | Periwinkle | `timezone` |
| Destination Forecast | Tan, adjusted toward amber | `forecast` |
| Unit Converter | Plum | `units` |
| Travel Countdown | Teal | `countdown` |

The tool list is defined in [`src/lib/tools.ts`](../src/lib/tools.ts). Color is
applied through the `[data-tool]` attribute hook, set to the route name
(`tool.route.slice(1)`). Any element with `data-tool` (card, popover row,
toolbar pill, the navbar trigger for the current tool) receives these
variables, with light and dark values in the `[data-tool]` block of
`src/index.css`:

`--card-edge`, `--card-icon`, `--card-icon-bg`

This block is the only place tool colors are defined; component rules such as
`.tool-card` only read the variables. Keep colors tied to the tool route, not
its grid position. When adding a tool, define light and dark values for all
three variables under its `data-tool` value.

Check contrast in both themes against the actual adjacent colors: the resting
edge must reach at least 3:1 against the page background, the icon must remain
distinguishable from its stamp fill, and the focus outline must be visible.
Palette colors are starting points, not a guarantee; adjust the shades as needed.

#### Postcard card

`.tool-card` uses `--card-paper` as its surface, a 1.5px solid `--card-edge`
border, 12px radius, and an inset 5px dashed frame (`::after`, 30% of the edge
color). The card has a stamp on top, then the label and description. Hover
deepens the shadow and, when motion is allowed, lifts the card 2px. The border
stays static. Keep the separate `:focus-visible` outline in `--card-edge`.
Settings and tools panels use `--card-paper` with a `--rule` border but no
dashed inner frame.

#### ToolStamp

[`ToolStamp`](../src/components/ToolStamp/ToolStamp.tsx) is the single
component for tool icons. Do not hand-roll stamp markup.

- Props: `icon` (Lucide component) and `size`: `card` (42px, default), `row`
  (30px, popover rows), `mini` (26px, Trip Cost pill). Sizing is driven by
  `--s`, `--step`, `--hole`, `--pad`, and `--pm-w` on `.stamp-wrap--{size}`.
- Decorative: the wrapper is `aria-hidden="true"`; the adjacent text label
  carries the name.
- Perforation: `.stamp` fills with `--card-icon-bg` and is cut with four
  radial-gradient masks (one per edge) combined by intersection. Declare both
  `-webkit-mask` / `-webkit-mask-composite: source-in` and the standard
  `mask` / `mask-composite: intersect`. An `@supports not (...)` fallback
  removes the mask and uses a plain 10px radius.
- Postmark: an SVG overlay, hidden at rest. On card hover or `:focus-visible`
  it appears (about 0.6 opacity) with a short stamp-in animation, and the stamp
  tilts -4deg. The current popover row shows its postmark at 0.7.
- Reduced motion: no transitions, tilt or animation; the postmark simply appears
  at its final state on hover and focus.
- Forced colors: the mask and fill are dropped for a `CanvasText` 1px border on
  `Canvas`, and the postmark and card dashed frame are hidden.

### 13.2 Paper background

The page background is `--bg` plus a tiled grain image (`grain-light.svg` or
`grain-dark.svg`, 200px tile) set on `html` only, with `data-theme="dark"`
selecting the dark variant. Do not use `background-attachment: fixed`, because
it forces repaints on scroll and is unreliable on mobile; the grain scrolls
with the page. Do not repeat the grain on `body` or on components.

### 13.3 Header translucency

The navbar and the Trip Cost mobile nav are translucent over the paper: 80%
`--bg` for the navbar and 94% for the mobile nav. The tint and
`backdrop-filter: blur(10px)` (with the `-webkit-` prefix) live on a `::before`
pseudo-element, with `isolation: isolate` on the host.

Never put `backdrop-filter` (or `filter`, `transform`) on an element that
contains `position: fixed` children. It makes that element the containing block
for them. The navbar holds the tools popover and its fixed full-screen
backdrop, so blurring `.navbar` itself would shrink the backdrop to the
header's box.

Fallbacks: `@supports not (backdrop-filter...)` makes the `::before` solid
`--bg`, and `prefers-reduced-transparency: reduce` does the same and removes
the blur.

### 13.4 Scrollbars

All scrollable surfaces use the same visual pattern: a thin, floating thumb over a transparent track. The thumb color derives from `--border-2` (adapts to light/dark theme automatically). No custom background is ever used for the track inside modals or panels.

#### Standard pattern

Every scrollable element requires both the Firefox shorthand and the WebKit triple to appear consistent across browsers.

```css
.my-scrollable {
  /* Firefox */
  scrollbar-width: thin;
  scrollbar-color: var(--border-2) transparent;
}

.my-scrollable::-webkit-scrollbar {
  width: 8px;           /* vertical; use height: 8px for horizontal */
}

.my-scrollable::-webkit-scrollbar-track {
  background: transparent;
}

.my-scrollable::-webkit-scrollbar-thumb {
  background: var(--border-2);
  border-radius: 999px;
  border: 2px solid transparent;  /* inset gap from container edge */
  background-clip: padding-box;   /* required for border trick to show through */
}
```

#### Horizontal scrollbars

Same pattern, swap `width` for `height` on the track, and set `height: 8px` on `::-webkit-scrollbar`.

```css
.my-h-scrollable {
  scrollbar-width: thin;
  scrollbar-color: var(--border-2) transparent;
}

.my-h-scrollable::-webkit-scrollbar {
  height: 8px;
}

.my-h-scrollable::-webkit-scrollbar-track {
  background: transparent;
}

.my-h-scrollable::-webkit-scrollbar-thumb {
  background: var(--border-2);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
```

#### Body / page scrollbar

The page-level (`html, body`) scrollbar is the only surface allowed to use a non-transparent track. It uses a semi-opaque variant of `--bg` so the scrollbar is visible against the page background:

```css
html,
body {
  scrollbar-width: thin;
  scrollbar-color: var(--border-2) color-mix(in srgb, var(--bg) 80%, transparent 20%);
}

body::-webkit-scrollbar-track {
  background: color-mix(in srgb, var(--bg) 82%, transparent 18%);
}
```

Do not apply a colored track to any component-level scrollable (panels, modals, sidebars). Use **transparent** only.

#### Responsive overrides

Mobile breakpoint (`max-width: 767px`) narrows the body and panel scrollbars to 7px to reduce visual weight on small screens:

```css
@media (max-width: 767px) {
  body::-webkit-scrollbar {
    width: 7px;
  }

  .save-data-panel::-webkit-scrollbar {
    width: 7px;
  }
}
```

Apply the same override for any new large panel that appears on mobile.

#### Token reference

| Token | Role |
|---|---|
| `--border-2` | Thumb color in all themes |
| `--bg` | Track base for page-level scrollbar only |
| `transparent` | Track background for all component-level scrollbars |

#### Existing implementations

| Selector | File | Notes |
|---|---|---|
| `html, body` | `src/index.css` | Page scrollbar; semi-opaque track |
| `.save-data-panel` | `src/index.css` | Modal panel; transparent track |
| `.ie-settings-modal` | `src/index.css` | Settings modal; transparent track |
| `.timezone-config-modal-scroll` | `src/index.css` | Timezone modal inner scroll area |
| `.forecast-day-strip` | `src/index.css` | Horizontal day strip; 8px height |

### 13.5 Page entrance motion

Stable top-level page containers use the shared `fadeUp` entrance in
`src/index.css`: 420 ms, an initial 14 px vertical offset, and ease timing.
Apply `data-page-entrance` to the page's `<main>` when it enters on navigation.
The animation uses backwards fill so the starting state applies before it runs
without retaining a transform after completion. This avoids changing fixed
positioning or stacking behavior once the entrance finishes.

Use the entrance once per page mount. Do not add it to live result lists,
changing cards, or filter updates, since those updates should not replay the
page motion. If a route renders different article content for a changed slug,
key the page container by that slug so a newly selected article gets its own
entrance.

The animation is disabled when `prefers-reduced-motion: reduce` is active.
Keep all page entrance motion covered by that preference.

### 13.6 Disclosure rows

Every collapsible section header uses [`DisclosureRow`](../src/components/DisclosureRow/DisclosureRow.tsx).
Do not hand-roll chevron, expand/collapse, or disclosure CSS. The component's
JSDoc is the authoritative API reference.

#### Props

| Prop | Description |
|---|---|
| `title` | Visible heading text; also the toggle button's accessible name. |
| `open`, `onOpenChange` | Controlled state; the caller owns it. |
| `headingLevel` | `2`, `3` or `4`. Defaults to `3`. |
| `icon` | Optional leading Lucide icon, 14px, decorative. |
| `info` | Tooltip text shown from an info button; also that button's `aria-label`. |
| `status` | Right-aligned summary, rendered outside the toggle button. |
| `actions` | Right-aligned controls, rendered only while effectively open. |
| `lockOpen` | Forces the row open. The toggle becomes a no-op and never calls `onOpenChange`. |
| `disabled` | Disables the toggle button; the open state is unchanged. |
| `toggleLabel` | Accessible name for the toggle when `title` alone is ambiguous. It should contain `title`. |
| `className` | Appended to the root `.disclosure` element's class list. |
| `data-testid` | Test hook on the root `<section>`. |
| `children` | Body content, always mounted. |

#### Rules

- **Status stays outside the toggle.** `status` (and `info` and `actions`) are
  siblings of the toggle button. The status is linked with `aria-describedby`,
  so the toggle's accessible name is exactly `title`, unless the caller passes
  `toggleLabel`, which then replaces it (it should contain `title`). Tests and
  screen readers depend on this. Never move status or actions inside the button.
- **Controlled state, persisted globally.** Pass `open` and `onOpenChange` from
  `useDisclosure(id, defaultOpen)` in
  [`disclosureStore.ts`](../src/store/disclosureStore.ts). Add each new row's id
  to the `DisclosureId` union in that file.
- **Default resolved once at mount.** `defaultOpen` is read on mount only. A
  stored value always wins, so a row never auto-opens or closes while the user
  works.
- **`lockOpen` does not write state.** It only forces the displayed state open.
  It must not overwrite the stored value, so the user's preference returns when
  the lock is released.
- **Body stays mounted.** A collapsed body is hidden with `aria-hidden` and
  `inert` but remains in the DOM, so drafts and component state survive collapse.
- **Group card details.** Each Trip Cost group card (`CoupleCard`) puts a
  `DisclosureRow` titled "Details" between the colored `.s-head` and the
  `.s-grand` total, so the group name and grand total stay visible when it is
  collapsed. Cards are open by default and each choice is remembered per group ID
  on this device with `useGroupDisclosure(groupId)` (at most 200 choices; see
  [data-sync-readiness](data-sync-readiness.md)). `.s-details` sets
  `--disclosure-pad-x: 15px` and removes the body inner padding, because `.s-body`
  already pads its content. The toggle's accessible name is
  `toggleLabel` ("Details for {name}", with "(group N)" added only when several
  groups share a name). The toggle is `disabled` while a rate is being edited
  inline, so collapse cannot hide an open draft; `.disclosure-toggle:disabled`
  uses `opacity: 0.55` and `cursor: not-allowed`.
- **Trip Cost FAQ.** [`TripCostHelp`](../src/features/trip/TripCostHelp.tsx) is one
  `DisclosureRow` with `headingLevel={2}` inside a `.card`, rendered by
  `TripCostPage` after `App`, so it sits below the page content and outside
  `<main>` on every mobile tab and on desktop. The row's `<section>` is the
  labelled region and its `h2` is the label; do not add a second landmark with the
  same label. It starts closed and its state is plain component state: it is not
  remembered and has no `DisclosureId`. Each answer is an `h3` and a `<p>`
  (`.trip-cost-help-q`, `.trip-cost-help-a`), using `--text` and `--text-2`. The
  `.trip-cost-help` wrapper matches the `.main` page widths and, at 767px and
  below, has 74px of bottom padding to clear the 58px fixed mobile nav; `.main`
  drops its own 74px tail there (`.main:has(~ .trip-cost-help)`). Answers must stay
  true to the app: rate lookups use an outside service, and trips live in this
  browser only.
- **Global UI preference, not trip data.** Disclosure state is stored under the
  `travel-toolkit-ui-state` key and is shared across trips. Do not store it in
  trip data.

#### Visual rules

- **Heading.** The title is 12px, weight 800, uppercase, `0.07em` letter-spacing,
  and `--text-2`.
- **Spacing.** `.disclosure` sets `--disclosure-pad-x: 16px`, which pads both the
  head and the body. The flush variant sets `--disclosure-pad-x: 0` on the row, as
  `.cb.disclosure` does, so content aligns with the container edge. Do not use
  `--disclosure-pad-y` in new rules: it is defined (12px) but no rule in the block
  reads it.
- **Dividers come from the container.** The row draws no divider of its own. The
  trip information container adds one with `.trip-information-content > .disclosure`.
- **Expand motion.** The body animates `grid-template-rows` from `0fr` to `1fr` over
  250ms, and the chevron rotates over 0.15s. Both transitions are gated by
  `prefers-reduced-motion: no-preference`, and `reduce` removes them. Clipping is
  released once open so popovers inside the body are not cut off.
- **RTL.** The collapsed chevron rotates `+90deg` instead of `-90deg` under
  `:dir(rtl)`, and `.disclosure-sep` separators are mirrored with `scaleX(-1)`.
- **Focus.** The toggle uses the global `:focus-visible` ring. Do not add local
  `:focus-visible` rules to disclosure classes.
- **Badge.** `.disclosure-badge` has `--text` on an `--accent-soft` background with a
  `--border-2` border. Forced colors replace the border with `CanvasText`.

#### Token reference

| Token | Role |
|---|---|
| `--disclosure-pad-x` | Horizontal padding for head and body: 16px on `.disclosure`, 0 on the flush variant |
| `--disclosure-pad-y` | Defined as 12px on `.disclosure`; not read by any rule in the block |
| `--text-2` | Title and info button color |
| `--text-3` | Status text color |
| `--text` | Hover color for the toggle and info button; badge text |
| `--accent-soft` | Badge background |
| `--border-2` | Badge border |
| `--border` | Divider on `.trip-information-content > .disclosure` |

#### Existing implementations

| Selector | File | Notes |
|---|---|---|
| `.disclosure` | `src/components/ExtraCurrencies/ExtraCurrencies.tsx` | Extra currencies. `status` shows the added codes, or a "none" label, and is hidden while open. Has an `info` tooltip. |
| `.disclosure` | `src/components/RouteEditor/RouteEditor.tsx` | Trip route. `status` shows the route preview and stop count, plus a `.disclosure-badge` warning count. While open, only the badge shows. Body wrapper is `.route-editor-body`. |
| `.disclosure.cb` | `src/components/CostBreakdown/CostBreakdown.tsx` | Cost breakdown. Flush variant (`.cb.disclosure`, `--disclosure-pad-x: 0`). `actions` is the by-location / by-type view switcher. `lockOpen` is passed by `CostSummary.tsx` while the print dialog it opens is showing. |
| `.disclosure.s-details` | `src/components/CoupleCard/CoupleCard.tsx` | Trip Cost group card details. Sits between `.s-head` and `.s-grand`; state is per group ID via `useGroupDisclosure`. Passes `toggleLabel` and disables the toggle while a rate is edited inline. |
| `.disclosure` in `.trip-cost-help` | `src/features/trip/TripCostHelp.tsx` | Trip Cost FAQ. Heading level 2, closed by default, state not remembered. Sits below `App` on the Trip Cost page. |

## 14. Change Management Rules

When changing UI design:
1. Update this spec in the same pull request as implementation changes.
2. If adding/changing a token, update token tables in Section 4.
3. If altering breakpoints or layout behavior, update Section 6.
4. If adding a component or new state, update Section 8 and Section 10 as applicable.
5. If adding or changing a recurring CSS or component pattern, update Section 13.
6. Verify light and dark mode parity before merge.

Definition of done for design-affecting changes:
- Updated implementation
- Updated tests where behavior changed
- Updated this design spec

## 15. Version History

| Version | Date | Notes |
|---|---|---|
| 1.0 | 2026-03-21 | Initial site design specification authored from implemented UI, PRD, and architecture docs. |
| 1.1 | 2026-03-21 | Updated launcher and nav design rules: centered compact landing cards, 2x2 grid navigation tile layout, no dedicated grid-panel close button, and theme-aware icon tone tokens including larger top-bar grid icon sizing. |
| 1.2 | 2026-09-29 | Documented the title hierarchy and color-only hover and focus treatment for blog post card links. |
| 1.3 | 2026-09-30 | Documented shared Lucide tool-launcher icons and whole-link hover, focus, active, and reduced-motion behavior. |
| 1.4 | 2026-09-30 | Replaced the top-bar launcher image with a dedicated Lucide grid glyph using theme-aware `currentColor`; retained the existing trigger geometry and interactions. |
| 1.5 | Unreleased | Postcard theme restyle (next version): warm paper background with grain, new paper and rule tokens, perforated `ToolStamp` with postmark and per-tool `data-tool` colors, postcard landing cards and hero with flight path and world map (hero CTA removed), list-style tools popover marking the current tool, translucent header and mobile nav, stamp logo and app icons with maskable and apple-touch variants, and light/dark `theme-color`. Tool pages and the shared controls follow the same language: generic `.card` on `--card-paper` with a `--rule` border, a coral `--focus` ring, neutral `--text-3` border hover for buttons, inputs and dropdown triggers, `--hover-bg` option-row hover (initially `--surface-2`), and `--accent-soft` with `--topbar-accent` text for selected states. Follow-up: `--danger` darkened (light) / lightened (dark) for AA contrast with a new `--danger-fill`, new `--hover-bg` and `--control-*` tokens, a single global focus ring, a shared floating-panel surface, `ModalShell`, `SegmentedControl`, `ToolPage`/`ToolStatus`, and shared `Popover` helpers. |
| 1.6 | Unreleased | Added the clearable text input rule (8.9.1): every free-text input shows an X clear button when it has a value. |
| 1.7 | Unreleased | Merged `STYLE-GUIDE.md` into this document as Section 13 (Implementation Patterns) and renamed the document `DESIGN.md`. |
| 1.8 | Unreleased | Edit-row text controls use a 16px minimum font size on narrow screens to avoid mobile focus zoom while keeping viewport zoom enabled. |
| 1.9 | Unreleased | Documented Destination Forecast daily date formatting (years shown across calendar years) and the 31-day bounded pagination bar shown only for ranges longer than 31 days (8.12). |
| 1.10 | Unreleased | Documented Destination Forecast unavailable reading state (localized unit-free `.forecast-value-unavailable` across summary, table, single-day, high/low, and imperial views, keeping true zeroes) (8.12). |

The New Trip confirmation rechecks a saved trip before resetting; if the saved data cannot be verified, it offers the save and explicit discard choices.
