# Architecture

## Overview

Travel Toolkit is a travel-focused web app built as a set of routed tools under one shared TanStack Router shell. The current app includes a trip cost splitter, a currency converter, a timezone tracker, and a destination forecast tool. Persistent client state is stored locally with Zustand where appropriate, while async feature data is handled through TanStack Query.

## Runtime Model

- **Framework**: React with TanStack Router (file-based routing) on Vite, built as a single-page application (SPA)
- **Shared shell**: The root route provides the HTML document, theme bootstrap script, navigation, toast viewport, and route outlet
- **Async data**: TanStack Query manages remote and query-backed feature data
- **Client state**: Zustand stores persist trip data, timezone configuration, and currency converter preferences to `localStorage`
- **Deployment target**: Cloudflare Pages, serving the static `dist/` output as an SPA

The app has no project-owned backend or database. Some features fetch third-party data directly from the client, while others use in-repo datasets.

## Route Map

| Route | Module | Responsibility |
|---|---|---|
| `/` | `src/routes/index.tsx` | Travel Toolkit launcher page |
| `/trip` | `src/routes/trip.tsx` | Trip cost workflow |
| `/currency` | `src/routes/currency.tsx` | Currency converter |
| `/timezone` | `src/routes/timezone.tsx` | Timezone tracker |
| `/forecast` | `src/routes/forecast.tsx` | Destination forecast |

Tool metadata for labels, descriptions, and icons is centralized in `src/lib/tools.ts` and reused by the landing page and grid navigation.

## Shared App Shell

The root layout in `src/routes/__root.tsx` owns the shared runtime setup:

- Creates the TanStack Query client
- Injects the initial theme bootstrap script before hydration
- Renders the top navigation and route outlet inside a common app shell
- Mounts `ToastViewport` once for cross-tool notifications
- Enables React Query and TanStack Router devtools in development only

This allows each feature route to stay focused on its tool-specific UI while sharing the same document shell and navigation model.

## Feature Modules

### Trip Cost

The `/trip` route renders `TripToolbar` plus the existing cost-splitting application in `src/App.tsx`.

Key responsibilities:

- Manage trip groups, including non-paying travellers
- Record cost entries with shared, subset, or individual assignment
- Support per-trip and per-entry markup
- Group totals by original currency and compute totals in the selected target currency (USD by default) using auto-hydrated live rates, while preserving user overrides
- Persist trip state between sessions

Primary modules:

- `src/components/GroupSetup`
- `src/components/CostLedger`
- `src/components/CostSummary`
- `src/store/tripStore.ts`
- `src/lib/calculations.ts`

Workbook schema 3 preserves group identity in both layouts. Names are display-only, and the assignment ID array is the sole source of truth; shared costs write a blank assignment ID cell. Typed import errors guide recovery for ambiguous legacy names and incomplete or edited identity data. Version 1.6.1 accepts newer workbooks best-effort and may misassign duplicate group names, so faithful round trips require a schema 3-capable reader. See [data sync readiness](data-sync-readiness.md) for the workbook contract and compatibility details.

### Currency Converter

The `/currency` route renders `CurrencyTool`, a region-aware converter for 14 supported currencies. Each region exposes a subset, with USD and CAD always available.

Key responsibilities:

- Accept a base amount and two selected currencies
- Load snapshot rate data through TanStack Query
- Show the current conversion and base-to-target rate
- Handle retry UI when the query fails
- Persist the selected amount, base currency, target currency, and region across page reloads via `useCurrencyStore`

Primary modules:

- `src/features/currency/CurrencyTool.tsx`
- `src/store/currencyStore.ts`

### Timezone Tracker

The `/timezone` route renders a configurable clock dashboard.

Key responsibilities:

- Save a local timezone preference
- Add, remove, rename, and reorder tracked zones
- Switch each zone between analog and digital display
- Toggle per-zone UTC, date, and seconds visibility
- Persist timezone configuration across sessions

Primary modules:

- `src/features/timezone/TimezoneNavbar.tsx`
- `src/features/timezone/ClockGrid.tsx`
- `src/features/timezone/ConfigModal`
- `src/store/timezoneStore.ts`

### Destination Forecast

The `/forecast` route renders a destination lookup and climate summary workflow.

Key responsibilities:

- Search destinations through geocoding
- Select a travel date range
- Fetch climate averages for that destination and date window
- Display local time, climate summary metrics, and daily breakdowns
- Overlay curated events that match the selected destination and date range

Forecast data is a mixed model:

- Geocoding and climate summaries are fetched from Open-Meteo APIs
- Event overlays come from the local `forecastEvents.ts` dataset

## State Ownership

### Persisted stores

| Store | Storage key | Purpose |
|---|---|---|
| `src/store/tripStore.ts` | `travel-toolkit-trip-data` | Trip cost data, theme, exchange rates, and region selection |
| `src/store/timezoneStore.ts` | `travel-toolkit-timezone-data` | Local timezone preference and tracked timezone cards |
| `src/store/currencyStore.ts` | `travel-toolkit-currency-data` | Selected region, last-used amount, base currency, and target currency for the currency converter |
| `src/store/disclosureStore.ts` | `travel-toolkit-ui-state` | Open/closed state of collapsible rows (UI preference only; not trip data, not exported) |
| `src/store/slotSortStore.ts` | `travel-toolkit-slot-sort` | How the save panel orders its cards (UI preference only; never rewrites slot positions) |

### Ephemeral stores

| Store | Purpose |
|---|---|
| `src/store/toastStore.ts` | In-memory notification queue for success, warning, and error toasts |

### Query-managed data

TanStack Query handles feature data that does not belong in a persisted store:

- Currency snapshot queries
- Currency metadata and provider queries
- Forecast geocoding lookups
- Forecast climate queries

## Trip Cost Domain Logic

Core trip calculations live in `src/lib/calculations.ts`.

### Split types

| Split type | Who pays | Divisor |
|---|---|---|
| `shared` | All paying groups | `couples.length` |
| `subset` | Selected paying groups only | `assignedCoupleIds.length` |
| `individual` | One selected group | `1` |

Non-paying travellers are never included in the divisor.

### Markup

```text
effectiveMarkup = cost.markupOverride !== null ? cost.markupOverride : globalMarkup
finalCost = baseValue × (1 + effectiveMarkup / 100)
```

### Currency handling inside the trip tool

- Cost entries retain their original currency code
- Live USD exchange rates are hydrated for every currency the trip uses (region currencies, USD and CAD, extra currencies, cost currencies, and the trip currency); user-entered overrides are preserved
- Grand totals in the selected target currency appear only when all currencies in scope have rates

### Rounding

Half-up rounding is used for per-group cost allocation. Any remainder introduced by rounding is applied to the first group when that keeps its share nonnegative. If the adjustment would make the first share negative, the rounded total is allocated as integer cents: each eligible group receives the quotient and the first remainder-count groups receive one extra cent. This keeps shares nonnegative while preserving exact totals.

## External Data and Integrations

| Feature | Data source | Notes |
|---|---|---|
| Currency converter | Frankfurter v2 API | Live exchange rates; metadata and provider information are also fetched from the API |
| Forecast geocoding | Open-Meteo geocoding API | Direct client fetch |
| Forecast climate | Open-Meteo climate API | Direct client fetch of a fixed 2000-01-01..2020-12-31 baseline for the location; aggregates the selected date range client-side by month/day |
| Forecast events | Local generated dataset | Refreshed through `scripts/sync-forecast-events.mjs` |

## Persistence and Storage

Explicit slot saves write the candidate envelope before publishing slot state. The storage adapter reports verified equality, a completed write, blocked storage, or I/O failure; action validation failures are reported separately. Failed saves do not advance the working-trip baseline. A failed hydration read blocks writes until the store rehydrates successfully; a slot replaced synchronously during publication prevents the original save from reporting success. The New Trip confirmation verifies current slot data against durable storage before treating a trip as saved.

- Zustand `persist` rehydrates trip, timezone, and currency converter preferences automatically on page load
- Theme is restored before hydration through an inline bootstrap script in the root route
- Toasts are intentionally not persisted
- Query results are cached in memory by TanStack Query according to feature-specific query settings
- See [Data Sync Readiness](data-sync-readiness.md) for the persisted data scope and migration contract.

All persisted stores go through `createPersistedStore` in `src/store/persist/`, which provides backup and quarantine protection.

The trip and save-slot stores use a storage coordinator and Zustand adapter for every protected write. The coordinator serializes hydration and mutations under a per-key Web Lock, compares raw storage with the last confirmed baseline, and reports conflicts or unavailable coordination. Protected writes require Web Locks and have no unlocked fallback. A failed read leaves the baseline unknown; recovery hydrates before a caller can reconsider its intent. If a direct edit arrives during hydration, the adapter preserves the edit, rejects persistence, and finishes hydration without replacing the in-memory state.

The trip reset flow restores the trip store to its initial state while preserving the currently active theme.

## Testing

The repo uses Vitest and React Testing Library for unit, component, and integration coverage. Tests are colocated with feature modules and shared components, with additional integration coverage at the app level.

## Deployment

Travel Toolkit is a static SPA deployed to Cloudflare Pages. A push to `main` triggers an automatic build and deploy. There is no server runtime. See `docs/HOW-TO-DEPLOY.md`.

`npm run build` runs `tsc -b`, `vite build`, then `scripts/prerender.mjs`, which writes one static HTML file per route plus `sitemap.xml` and `llms.txt` into `dist/` for SEO. `wrangler.toml` serves `./dist` with `not_found_handling = "single-page-application"`, so unknown paths fall back to the SPA shell.

## Architecture Boundaries

- No first-party backend API or database is defined in this repo
- Remote data access uses direct client fetches for currency rates, metadata, and providers, plus forecast data
- The currency converter fetches live rates, metadata, and provider information from the Frankfurter v2 API
- The trip and timezone tools are fully client-side and persist locally in the browser
