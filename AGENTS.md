# Travel Toolkit Agent Instructions

When `VISION.md` and `STRATEGY.md` exist, read them before planning or implementing a change and check the change against their aligns and resist tests. If a change conflicts with them, stop and ask the owner. When this file changes, keep it consistent with `VISION.md`.

## Project boundaries

- **No backend.** The app is a Vite + TanStack Router SPA deployed as static files to Cloudflare, with a prerender step. Do not add server code without asking.
- **Persisted state.** Zustand stores persist to `localStorage` through `createPersistedStore` (`src/store/persist/`, keys in `keys.ts`). When you change the shape of a persisted store, bump its `version` and add a `migrate` step so returning users keep their data.
- **Interface text.** User-facing strings go through i18next (`t()`), not hardcoded text, including `aria-label` and `title`. Languages are registered only in `src/i18n/languages.ts`; to add or change one, follow "Adding a language" in `docs/internationalization.md`.
- **Generated files.** Do not hand-edit these; regenerate them:
  - `src/routeTree.gen.ts`: `npm exec -- tsr generate`
  - `src/features/forecast/forecastEvents.ts`: `npm run sync:events` (needs `.env`, see `.env.example` and ADR 0001)
  - `src/features/trip/airports.generated.ts`: `npm run sync:airports`
  - `public/brand/*.png`: edit `public/favicon.svg`, then `npm run brand:png`
- **UI changes.** Follow `docs/DESIGN.md` (tokens, theming, components, and recurring CSS patterns). Update it in the same change as any UI change.

### Release versioning

To release a new version of the site, follow `.github/skills/release-site/SKILL.md`.

After `update-changelog` saves a dated release entry, run these without asking, in order, and wait for each to finish (resolve any error or question first):

1. `.github/skills/update-package-version/SKILL.md`: sync `package.json` and `package-lock.json` to the entry.
2. `.github/skills/changelog-to-blog/SKILL.md`: create the release blog post, asking for any required publication details.

Run neither if the entry was not saved.

## Validation

Run before finishing a change:

- `npm run typecheck`
- `npm run lint`
- `npm test -- --run` (plain `npm test` watches)
- `npm run i18n:check` (when touching strings or languages)
- `npm run brand:check` (when touching icons)
- `npm run build` (typecheck, build and prerender)
- `npm run capture:readme-screenshots` regenerates the light and dark pair used by the README picture block; run it after a visible UI change.

## Deployment

- Pushing to `main` triggers an automatic production deploy.
- Never push, merge to `main`, or tag without the owner's explicit instruction.
- Local commits on `main` are fine until pushed.
- Use `dev` as the working branch.
- See the [deployment guide](docs/HOW-TO-DEPLOY.md).

## Documentation

- [Vision](VISION.md): what the project is and refuses; rarely changes
- [Strategy](STRATEGY.md): current focus, bets and what is deferred; changes each release
- [README](README.md): setup and routes
- [Architecture](docs/ARCHITECTURE.md): read before changing structure, data flow or module boundaries
- [Changelog](CHANGELOG.md): released changes; follow its format when adding an entry
- [Decisions](docs/decisions/): why things are built this way; add an ADR for hard-to-reverse choices
- [Design](docs/DESIGN.md): UI tokens, theming, components, accessibility and CSS patterns
- [Internationalization](docs/internationalization.md): adding or changing interface languages
