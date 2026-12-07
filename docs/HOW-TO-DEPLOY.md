# How to Deploy

Travel Toolkit is a static single-page application (SPA). Every push to `main` builds and deploys automatically on Cloudflare Pages. There is no manual release step and no server runtime.

## Release flow

1. Finish the change on a branch and open a pull request.
2. Merge to `main`. Cloudflare Pages detects the push, builds, and publishes.
3. Check the deployment in the Cloudflare dashboard (Workers & Pages, then the project) and open the live site.

For a versioned release, update the changelog first (`update-changelog` skill). That also syncs `package.json` and writes the release blog post, as described in `AGENTS.md`. Then merge to `main` as above. Agents follow the [`release-site` skill](../.github/skills/release-site/SKILL.md), which releases from `dev` with a fast-forward instead of a pull request.

## Pages project settings

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node.js version | 22.12 or newer (`engines` in `package.json`) |

`npm run build` runs `tsc -b`, `vite build`, then `scripts/prerender.mjs`. The prerender step writes one HTML file per route plus `sitemap.xml` and `llms.txt` into `dist/`.

## SPA routing

`wrangler.toml` sets `not_found_handling = "single-page-application"` for `./dist`, so unknown paths fall back to the app shell and TanStack Router handles them in the browser.

## Environment variables

Set these in the Pages project (Settings, then Variables and Secrets). Vite reads `VITE_` variables at build time, so changing one needs a new deployment.

| Variable | Purpose | Required |
|---|---|---|
| `VITE_GA_MEASUREMENT_ID` | Google Analytics measurement ID | No |
| `SITE_ORIGIN` | Overrides the site origin used for the sitemap and SEO tags (`http://` or `https://`) | No |

`FORECAST_SHEET_URL` is not a Pages variable. It is a GitHub Actions secret used by the weekly forecast sync (below).

## Scheduled forecast sync

`.github/workflows/sync-forecast-events.yml` runs every Monday at 07:00 UTC (and on demand). It pulls events from the spreadsheet and commits `src/features/forecast/forecastEvents.ts` to `main`. That push triggers a normal Pages deploy. See `docs/decisions/0001-keep-forecast-events-as-generated-snapshot.md`.

## Verify a build locally

```sh
npm run build
npm run preview
```

## Rollback

In the Cloudflare dashboard, open the project's Deployments list and roll back to a previous successful deployment. Or revert the commit on `main`, which deploys the revert.
