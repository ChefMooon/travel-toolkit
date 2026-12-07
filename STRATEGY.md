# Travel Toolkit Strategy

<!-- strategy: author-approved 2026-12-07 -->

Serves `VISION.md`. The vision decides what is allowed; this file decides what is wanted now.

## Current focus
v1.6.1 shipped easier trip cost entry on phones and an app icon that is no longer cropped.
The next releases are about letting travellers take their trips with them as files, and finishing language coverage.

## Bets
### Trip data portability
Serves: "The traveller's data is theirs" (export and re-import).
Why now: workbook export and re-import passes an automated round-trip test (`0575280`), but real exported files and real Save as PDF are unchecked, and the backlog still asks for `.json` and PDF export.
Done when: a real trip exports to a file and re-imports unchanged, and Save as PDF shows the whole trip.

### Finish language coverage
Serves: "Reachable by anyone".
Why now: [site-internationalization-plan.md](docs/plans/site-internationalization/site-internationalization-plan.md) is still IN_PROGRESS (phase 4 of 4), though fr-FR, fr-CA, es-ES and es-MX locales exist.
Done when: the plan is verified and closed, and `npm run i18n:check` passes.

## Not now
- Opt-in cloud-backed sync (v1.7.0): aligns with "The traveller's data is theirs" but needs server code, which `AGENTS.md` forbids without the owner's approval. Remaining work is listed in `docs/data-sync-readiness.md`. Deferred until portability is done.
- Trip Cost usability ideas (mobile add and edit window, trip sorting, help section): valid, deferred until portability is done.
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
- Current release is 1.6.1 (`package.json`).
- The site is static and deploys from `main` to Cloudflare Pages (`docs/HOW-TO-DEPLOY.md`).
- Work happens on `dev`; pushing `main` publishes the live site.
- Interface languages beyond English are fr-FR, fr-CA, es-ES and es-MX (`src/i18n/locales`).
- There is no backend or sync service; persistence is `localStorage` only (`docs/data-sync-readiness.md`).
- A consent banner gates analytics (`src/components/ConsentBanner`).
- The weekly forecast sync workflow is switched off.
