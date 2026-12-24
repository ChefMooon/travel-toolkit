# Data Sources and APIs

This project does not use a project-owned backend or database. All runtime data comes from a mix of third-party APIs, checked-in datasets, and browser-provided APIs/state.

## Runtime Data Inventory

| Surface | Source | Type | Used by | Notes |
|---|---|---|---|---|
| Currency exchange rates | Frankfurter v2 API (`/v2/rates`) | External HTTP API | `CurrencyTool` via `useCurrencySnapshot` | Fetches live rates for the selected base currency scoped to region-visible currencies. Results are fresh for 5 minutes; polls every 5 minutes while the page is open, pauses in hidden tabs, and refetches stale data on window focus. Changing base or region selects a keyed query that may reuse a fresh cached result. |
| Trip Cost exchange rates | Frankfurter v2 API (`/v2/rates`) | External HTTP API | `CostSummary` via `useTripRates` | Fetches live rates base=USD for the trip's currency list (region currencies, USD and CAD, extra currencies, cost currencies, and the trip currency; USD is omitted from quotes). Uses a separate query key from the converter. Results are fresh for 5 minutes; polls every 5 minutes while active, pauses in hidden tabs, and refetches stale data on window focus. Changing the trip currency list selects a keyed query that may reuse a fresh cached result. |
| Currency metadata | Frankfurter v2 API (`/v2/currencies`) | External HTTP API | `CurrencyTool` via `useCurrencyMetadata` | Fetches full currency names and symbols; dropdown labels use the names. Results are fresh for 24 hours; inactive cache entries may be removed earlier, so this is not a once-per-session guarantee. |
| Currency providers | Frankfurter v2 API (`/v2/providers`) | External HTTP API | `CurrencyTool` via `useCurrencyProviders` | Provider list with source links and per-provider currency coverage. Filtered client-side to show providers relevant to the selected pair. Results are fresh for 24 hours; inactive cache entries may be removed earlier. |
| Currency converter state | Browser `localStorage` via Zustand `persist` | Browser storage | [src/store/currencyStore.ts](../src/store/currencyStore.ts) | Persists the selected region, last-used amount, base currency, and target currency under `travel-toolkit-currency-data`. On page reload the converter restores exactly where the user left off. When the region changes, any stored currency not available in the new region is reset to a valid default. |
| Destination search | Open-Meteo geocoding API | External HTTP API | Forecast destination search in [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts) | Called with the user’s search query to resolve candidate destinations, coordinates, timezone, and population. |
| Climate summary | Open-Meteo climate API | External HTTP API | Forecast climate lookup in [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts) | Fetches a fixed `2000-01-01`..`2020-12-31` baseline for destination coordinates (`EC_Earth3P_HR`) and aggregates the selected calendar date range client-side by month/day. |
| Forecast events | Checked-in event list generated from an external CSV source | Local generated dataset | Forecast event overlay in [src/features/forecast/forecastEvents.ts](../src/features/forecast/forecastEvents.ts) | Runtime code filters the generated event list by destination and date range. The source sheet is synced by [scripts/sync-forecast-events.mjs](../scripts/sync-forecast-events.mjs). |
| Airports and cities | Checked-in airport list generated from OurAirports `airports.csv` | Local generated dataset | Trip route stop suggestions in [src/features/trip/airportSearch.ts](../src/features/trip/airportSearch.ts) | Loaded lazily via dynamic `import()` on first focus of the stop name input; search is local with no runtime network calls. Synced manually by [scripts/sync-airports.mjs](../scripts/sync-airports.mjs) (`npm run sync:airports`). |
| Trip state | Browser `localStorage` via Zustand `persist` | Browser storage | [src/store/tripStore.ts](../src/store/tripStore.ts) | Persists trip name, markup, couples, costs, exchange rates, theme, region, and `targetCurrency` under `travel-toolkit-trip-data`. `isOverridden` flag on exchange rate entries is backward-compatible with existing persisted data. |
| Timezone state | Browser `localStorage` via Zustand `persist` | Browser storage | [src/store/timezoneStore.ts](../src/store/timezoneStore.ts) | Persists the local timezone preference and tracked timezone cards under `travel-toolkit-timezone-data`. |

## External APIs

### Frankfurter API

#### Exchange Rates

- Endpoint: `https://api.frankfurter.dev/v2/rates`
- Location: [src/features/currency/currencyData.ts](../src/features/currency/currencyData.ts)
- Purpose: Fetch live exchange rates for the currency converter
- Input: `base` (selected base currency ISO code), `quotes` (comma-separated region-scoped target currencies)
- Output used: `date` (mapped to `updatedAt`), `quote` and `rate` pairs from the response array
- Freshness: `staleTime: 5 minutes`; polls every 5 minutes while the currency page is mounted, pauses polling in hidden tabs, and refetches stale data on window focus. Changing base or region selects a keyed query that may reuse a fresh cached result.

#### Trip Cost Exchange Rates (`useTripRates`)

- Endpoint: `https://api.frankfurter.dev/v2/rates`
- Location: [src/features/currency/useTripRates.ts](../src/features/currency/useTripRates.ts)
- Purpose: Auto-hydrate live exchange rates for the Trip Cost tool (base=USD, every currency the trip uses)
- Input: `currencies` = the trip's sorted currency list; `quotes` = that list with USD removed
- Output used: `rates` Record inverted to `rateToUSD` (e.g. `rates['EUR'] = 0.91` → stored `rateToUSD = 1/0.91`)
- Freshness: `queryKey: ['currency', 'trip-rates', 'USD', <sorted quotes>]` — separate from `useCurrencySnapshot('USD', region)`, so the trip rates no longer share its cache; `staleTime: 5 minutes`, polls every 5 minutes while active (not in background), and refetches stale data on window focus

#### Currency Metadata

- Endpoint: `https://api.frankfurter.dev/v2/currencies`
- Location: [src/features/currency/currencyData.ts](../src/features/currency/currencyData.ts)
- Purpose: Fetch full currency names and symbols for the converter; dropdown labels use the names
- Input: None
- Response fields: `iso_code`, `name`, `symbol` (currency names are used in dropdown labels)
- Freshness: `staleTime: 24 hours`; this marks results fresh when present in cache, but does not guarantee retention or a single fetch per session

#### Currency Providers

- Endpoint: `https://api.frankfurter.dev/v2/providers`
- Location: [src/features/currency/currencyData.ts](../src/features/currency/currencyData.ts)
- Purpose: List all data sources behind the Frankfurter rates; displayed in the Data Sources section of the currency page
- Input: None
- Output used: `key`, `name`, `data_url`, `currencies` (used client-side to filter providers that cover the selected base and target currency)
- Freshness: `staleTime: 24 hours`; this marks results fresh when present in cache, but does not guarantee retention or a single fetch per session

### Open-Meteo Geocoding API

- Endpoint: `https://geocoding-api.open-meteo.com/v1/search`
- Location: [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts)
- Purpose: Search destinations for the forecast tool
- Input: search text, result count, language, and JSON format flag
- Output used: `id`, `name`, `country`, `country_code`, `admin1`, `latitude`, `longitude`, `timezone`, and `population`

### Open-Meteo Climate API

- Endpoint: `https://climate-api.open-meteo.com/v1/climate`
- Location: [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts)
- Purpose: Fetch climate averages for a destination and date window
- Input: latitude, longitude, baseline start and end dates, model, and daily metric list
- Output used: daily temperature, precipitation, rainfall, snowfall, sunshine duration, daylight duration, and windspeed series

## In-Repo Datasets

### Forecast events

The forecast tool overlays a small set of curated events from [src/features/forecast/forecastEvents.ts](../src/features/forecast/forecastEvents.ts). The file is generated by [scripts/sync-forecast-events.mjs](../scripts/sync-forecast-events.mjs) from a CSV source referenced by the `FORECAST_SHEET_URL` environment variable.

The sync script validates each row, keeps only supported event types, and rewrites the checked-in TypeScript dataset.

The rationale for using a generated snapshot instead of fetching the sheet at runtime is recorded in [ADR 0001](decisions/0001-keep-forecast-events-as-generated-snapshot.md).

#### Syncing the dataset locally

- Run `npm run sync:events` from the project root.
- The script reads `FORECAST_SHEET_URL` from [./.env](../.env) via Node's `--env-file` support.
- The workspace requires Node 22.18 or later.
- The sync finds the header row by the exact names `id`, `name`, `location key`, `startDate`, `endDate`, `year`, `description`, and `type`. Extra columns are ignored.
- Bad rows are skipped with GitHub Actions warnings. Invalid dates, unknown event types, and duplicate IDs within the same year are not written.
- Events with the same ID can appear in multiple years; runtime matching prefers a year-specific row and falls back to the widest date range.

### Airports (OurAirports)

- Source: OurAirports open data, `airports.csv` from https://github.com/davidmegginson/ourairports-data (see https://ourairports.com/data/)
- License: public domain. The data page states "All data is released to the Public Domain, and comes with no guarantee of accuracy or fitness for use." and the repository's LICENSE is the Unlicense ("This is free and unencumbered software released into the public domain.")
- Only named records with a 3-letter IATA code and type `large_airport`, `medium_airport` or `small_airport` are kept (no heliports, closed sites or code-less records). Duplicate IATA codes keep the record with the better airport rank. Output is [src/features/trip/airports.generated.ts](../src/features/trip/airports.generated.ts)
- Regenerate manually with `npm run sync:airports`; there is no CI job for it

#### Route stop suggestions

The stop-name field in [StopIdentityFields](../src/components/RouteEditor/StopIdentityFields.tsx) accepts any text; suggestions are optional. Focusing the field lazily loads the generated airport data and builds an in-memory search index in [airportSearch.ts](../src/features/trip/airportSearch.ts). Search is local and makes no runtime network requests.

Search ignores case and accents and collapses surrounding or repeated whitespace. It returns no suggestions for queries shorter than two characters and shows at most eight results. Airport matches include IATA-code prefixes and name or city prefixes at the beginning of a word. Results are ordered in these groups:

1. Exact IATA-code matches.
2. City-prefix matches for cities with at least one large or scheduled medium airport.
3. Matching large and scheduled medium airports.
4. Other city matches at the beginning of a word.
5. Remaining matching airports.

Within airport groups, lower rank comes first, then matches starting at the beginning of the code, name, or city, followed by airport name and IATA code. Cities are deduplicated by normalized city name and country. Ranks are: large airport (0), scheduled medium (1), unscheduled medium (2), scheduled small (3), and unscheduled small (4).

Selecting an airport fills the stop label with its municipality (or airport name if no municipality is available) and fills its IATA code. Selecting a city fills the label and clears the code. Users can edit the code or enter a custom stop name without selecting a suggestion. The matching and ranking behavior is covered by [airportSearch.test.ts](../src/features/trip/airportSearch.test.ts).

## Browser and Runtime APIs

### Timezone and date APIs

- `Intl.DateTimeFormat().resolvedOptions().timeZone` is used to detect the user’s local timezone in [src/store/timezoneStore.ts](../src/store/timezoneStore.ts) and [src/features/timezone/timezones.ts](../src/features/timezone/timezones.ts)
- `Intl.supportedValuesOf('timeZone')` is used in [src/features/timezone/timezones.ts](../src/features/timezone/timezones.ts) to build the available timezone list when the browser supports it
- `Intl.DateTimeFormat` is used for time and date formatting in [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts) and [src/features/forecast/ForecastTool.tsx](../src/features/forecast/ForecastTool.tsx)

### Storage and IDs

- Zustand `persist` writes trip, timezone, and currency converter preferences to `localStorage`
- `crypto.randomUUID()` is used for generated IDs in [src/store/tripStore.ts](../src/store/tripStore.ts), [src/store/timezoneStore.ts](../src/store/timezoneStore.ts), and [src/features/timezone/timezones.ts](../src/features/timezone/timezones.ts)

### Network requests

- The currency converter uses the browser `fetch` API for Frankfurter v2 requests in [src/features/currency/currencyData.ts](../src/features/currency/currencyData.ts)
- The forecast tool uses the browser `fetch` API for Open-Meteo requests in [src/features/forecast/forecastData.ts](../src/features/forecast/forecastData.ts)
- The airports sync script uses Node’s built-in `fetch` to download the OurAirports CSV in [scripts/sync-airports.mjs](../scripts/sync-airports.mjs); the app itself makes no airport network requests
- The forecast sync script uses Node’s built-in `fetch` to download the CSV source in [scripts/sync-forecast-events.mjs](../scripts/sync-forecast-events.mjs)

## Summary

- Currency conversion uses live rates from the Frankfurter v2 API; metadata and providers use a 24-hour `staleTime`, and rate queries poll every 5 minutes while active and refetch on window focus
- Forecast search and climate data are fetched live from Open-Meteo
- Forecast events are sourced externally but committed into the repo as generated data
- Trip, timezone, and currency region tools persist only in the browser
- Trip data, timezone settings, and currency converter preferences persist in browser storage only
- There is no first-party API server in this repository