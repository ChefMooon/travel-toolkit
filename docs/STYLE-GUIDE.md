# Style Guide

Companion to [SITE-DESIGN-SPEC.md](./SITE-DESIGN-SPEC.md). This document covers recurring CSS patterns that must be applied consistently across the codebase. When SITE-DESIGN-SPEC and this document conflict, prefer SITE-DESIGN-SPEC.

---

## Home page tool cards

Tools are shown as postcards carrying a postage stamp. Rule: **stamps mean
tools.** The perforated stamp is reserved for tool identity (home cards, the
tools popover, the Trip Cost toolbar pill) and is not used as general
decoration.

### Tool color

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

### Postcard card

`.tool-card` uses `--card-paper` as its surface, a 1.5px solid `--card-edge`
border, 12px radius, and an inset 5px dashed frame (`::after`, 30% of the edge
color). The card has a stamp on top, then the label and description. Hover
deepens the shadow and, when motion is allowed, lifts the card 2px. The border
stays static. Keep the separate `:focus-visible` outline in `--card-edge`.
Settings and tools panels use `--card-paper` with a `--rule` border but no
dashed inner frame.

### ToolStamp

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

## Paper background

The page background is `--bg` plus a tiled grain image (`grain-light.svg` or
`grain-dark.svg`, 200px tile) set on `html` only, with `data-theme="dark"`
selecting the dark variant. Do not use `background-attachment: fixed`, because
it forces repaints on scroll and is unreliable on mobile; the grain scrolls
with the page. Do not repeat the grain on `body` or on components.

## Header translucency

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

## Scrollbars

All scrollable surfaces use the same visual pattern: a thin, floating thumb over a transparent track. The thumb color derives from `--border-2` (adapts to light/dark theme automatically). No custom background is ever used for the track inside modals or panels.

### Standard pattern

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

### Horizontal scrollbars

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

### Body / page scrollbar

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

### Responsive overrides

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

## Page entrance motion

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

### Token reference

| Token | Role |
|---|---|
| `--border-2` | Thumb color in all themes |
| `--bg` | Track base for page-level scrollbar only |
| `transparent` | Track background for all component-level scrollbars |

### Existing implementations

| Selector | File | Notes |
|---|---|---|
| `html, body` | `src/index.css` | Page scrollbar; semi-opaque track |
| `.save-data-panel` | `src/index.css` | Modal panel; transparent track |
| `.ie-settings-modal` | `src/index.css` | Settings modal; transparent track |
| `.timezone-config-modal-scroll` | `src/index.css` | Timezone modal inner scroll area |
| `.forecast-day-strip` | `src/index.css` | Horizontal day strip; 8px height |

## Disclosure rows

Every collapsible section header uses [`DisclosureRow`](../src/components/DisclosureRow/DisclosureRow.tsx).
Do not hand-roll chevron, expand/collapse, or disclosure CSS. The component's
JSDoc is the authoritative API reference.

### Props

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
| `className` | Appended to the root `.disclosure` element's class list. |
| `data-testid` | Test hook on the root `<section>`. |
| `children` | Body content, always mounted. |

### Rules

- **Status stays outside the toggle.** `status` (and `info` and `actions`) are
  siblings of the toggle button. The status is linked with `aria-describedby`,
  so the toggle's accessible name is always exactly `title`. Tests and screen
  readers depend on this. Never move status or actions inside the button.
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
- **Global UI preference, not trip data.** Disclosure state is stored under the
  `travel-toolkit-ui-state` key and is shared across trips. Do not store it in
  trip data.

### Visual rules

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

### Token reference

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

### Existing implementations

| Selector | File | Notes |
|---|---|---|
| `.disclosure` | `src/components/ExtraCurrencies/ExtraCurrencies.tsx` | Extra currencies. `status` shows the added codes, or a "none" label, and is hidden while open. Has an `info` tooltip. |
| `.disclosure` | `src/components/RouteEditor/RouteEditor.tsx` | Trip route. `status` shows the route preview and stop count, plus a `.disclosure-badge` warning count. While open, only the badge shows. Body wrapper is `.route-editor-body`. |
| `.disclosure.cb` | `src/components/CostBreakdown/CostBreakdown.tsx` | Cost breakdown. Flush variant (`.cb.disclosure`, `--disclosure-pad-x: 0`). `actions` is the by-location / by-type view switcher. `lockOpen` is passed by `CostSummary.tsx` while the print dialog it opens is showing. |
