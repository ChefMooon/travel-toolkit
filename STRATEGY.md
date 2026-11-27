# Travel Toolkit Strategy

<!-- strategy: author-approved 2026-11-27 -->

Serves `VISION.md`. The vision decides what is allowed; this file decides what is wanted now.

## Current focus
v1.6.0 shipped the trip route, destinations and cost breakdown, and made saved data sync-ready.
The next release is about letting travellers take their trips with them as files, and finishing language coverage.

## Bets
### Trip data portability
Serves: "The traveller's data is theirs" (export and re-import).
Why now: backlog items for `.json` export and import, and PDF export. `a517dee` already added print views, and `cee68a8` made persistence sync-ready.
Done when: a trip exports to a file and re-imports unchanged.

### Finish language coverage
Serves: "Reachable by anyone".
Why now: `site-internationalization-plan.md` is still IN_PROGRESS (phase 4 of 4), though fr-FR, fr-CA, es-ES and es-MX locales exist.
Done when: the plan is verified and closed, and `npm run i18n:check` passes.

## Not now
- Opt-in cloud-backed sync (hub note v1.7.0): aligns with "The traveller's data is theirs" but needs server code, which `AGENTS.md` forbids without the owner's approval. Remaining work is listed in `docs/data-sync-readiness.md`. Deferred until portability is done.
- Trip Manager that combines all tools: valid, but large and overlaps the trip page work already shipped.
- Packing checklist, itinerary, visa and entry info: valid, but widen scope beyond the current utilities.
- Currency conversion history, collapsible cost groups, event date ranges: small polish, no current driver.
- Turnstile and site security review: not needed while there is no backend.
- Cron job to refresh forecast events: depends on owner infrastructure.

## Change triggers
- User feedback shows people want cross-device sync more than files, which would bring sync forward.
- A third-party data source (rates, climate, airports) changes terms or goes away.
- Cloudflare terms or limits change for static hosting.

## Current facts
- Current release is 1.6.0 (`package.json`).
- The site is static and deploys from `main` to Cloudflare Pages (`docs/HOW-TO-DEPLOY.md`).
- Interface languages beyond English are fr-FR, fr-CA, es-ES and es-MX (`src/i18n/locales`).
- There is no backend or sync service; persistence is `localStorage` only (`docs/data-sync-readiness.md`).
- A consent banner gates analytics (`src/components/ConsentBanner`).
- A `dev` branch for unpublished work does not exist yet (owner-confirmed, backlog item).

## Backlog
Obsidian: `01 - Project/General Development/web/travel-toolkit/Travel Toolkit Backlog.md` and the hub note `Travel Toolkit Home.md`.
