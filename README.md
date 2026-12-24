# Travel Toolkit

Travel Toolkit brings six travel planning utilities together in a static web app built with Vite, React, and TanStack Router. It runs without an account and is deployed on Cloudflare Pages.

> **AI disclosure:** This software was built with AI assistance under human design and review. Found a problem? Please report it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/home-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/images/home-light.png">
  <img src="./docs/images/home-light.png" alt="Travel Toolkit home page">
</picture>

## Features

- **Trip Cost** — plan destinations, split shared, subset, or individual expenses, apply markup, and review totals in a selected trip currency. Rates are fetched with manual overrides available; trips can be saved and exported or imported as workbooks.
- **Currency Converter** — convert using Frankfurter exchange rates. Its 14 supported currencies are EUR, USD, GBP, MXN, JPY, CAD, AUD, SGD, HKD, NZD, BRL, INR, THB, and ZAR; the region selection filters the available choices.
- **Timezone Tracker** — save and reorder clocks, customize their labels, and choose analog or digital display.
- **Unit Converter** — convert temperature, distance, weight, and volume.
- **Destination Forecast** — search destinations, view climate averages for travel dates, and see matching curated events.
- **Travel Countdown** — track upcoming, active, and past trips by date.

Trip data, saved trips, timezone cards, converter choices, and other preferences are stored in browser `localStorage` on this device; they are not synced between devices. Some tools fetch public data from third-party services. Choose System, Light, or Dark appearance in the app.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Tool launcher |
| `/trip` | Trip Cost |
| `/currency` | Currency Converter |
| `/timezone` | Timezone Tracker |
| `/units` | Unit Converter |
| `/forecast` | Destination Forecast |
| `/countdown` | Travel Countdown |
| `/blog` | Browse articles and filter by tag |
| `/blog/:slug` | Read a published article |

## Development

Use Node.js 22.18 or newer and npm. From the project directory:

```sh
npm ci
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm test -- --run` | Run the Vitest suite once (`npm test` watches) |
| `npm run typecheck` | Type-check the project |
| `npm run lint` | Lint the project with ESLint |
| `npm run i18n:check` | Check translation catalogs |
| `npm run build` | Type-check, build, and prerender production files |
| `npm run preview` | Serve the production build locally |

The build writes route HTML, `sitemap.xml`, and `llms.txt` to `dist/`. `SITE_ORIGIN` controls canonical URLs and SEO output and defaults to `https://travel-toolkit.pages.dev`; an override must start with `http://` or `https://`. Cloudflare Pages deploys pushes to `main`; see [How to Deploy](docs/HOW-TO-DEPLOY.md) for configuration and release steps.

## Contributing

Check changes against the [Vision](VISION.md) and [Strategy](STRATEGY.md), follow [AGENTS.md](AGENTS.md), and run the relevant validation above. Update the [architecture](docs/ARCHITECTURE.md), [content and structure guidance](docs/CONTENT-AND-STRUCTURE.md), and [changelog](CHANGELOG.md) when appropriate.

## License

[MIT](LICENSE)
