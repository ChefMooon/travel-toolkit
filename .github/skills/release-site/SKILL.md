---
name: release-site
description: 'Release a new version of the Travel Toolkit website: preflight, changelog, version, blog post, checks, dev preview, go-live on main and live verification. Use when the owner asks to release, ship or publish a new version of the site.'
---

# Release the Site

Take a versioned release from `dev` to the live site. Pushing `main` deploys
production, so `main` is only touched at step 8, after the owner says yes.
[`AGENTS.md`](../../../AGENTS.md) and the
[deployment guide](../../../docs/HOW-TO-DEPLOY.md) still apply.

## When to Use

Use this skill when the owner asks to release a new version of the website. It
is not for desktop draft releases, and it creates no tags or GitHub releases
(owner decision, 2026-12-07).

## Workflow

### 1. Version

The owner gives `major`, `minor`, `patch` or an exact `MAJOR.MINOR.PATCH`.
Never pick one; ask if it is missing. Calculate a bump from the `version` in
`package.json`. If a changelog heading already names a different version, ask.

### 2. Preflight (read-only)

Report the results and stop on anything unexpected.

- `git fetch origin`, then `git status` (the tree must be clean).
- Compare `main`, `dev`, `origin/main` and `origin/dev`, for example with
  `git rev-list --left-right --count A...B`. `origin/main` must be an ancestor
  of `dev`, or the go-live fast-forward will fail.
- List unpushed commits (`git log origin/dev..dev`,
  `git log origin/main..main`) and ask before including them.
- Check the weekly forecast sync with `gh workflow list --all`. When "Sync
  Forecast Events" is enabled it can commit to `main` during a release; tell
  the owner and agree how to handle it. Do not enable or disable it yourself.
- Find the last release commit
  (`git log dev -1 --grep="^chore(release): prepare" --format=%h`) and read
  every commit after it (`git log <sha>..dev`), including the diff where the
  subject is unclear. Every user-visible change must be in the changelog,
  whatever its type (`fix`, `refactor`, `style`, `chore` and others count).

### 3. Changelog approval

Draft the entry in the format of [`CHANGELOG.md`](../../../CHANGELOG.md), using
the `update-changelog` skill if your environment has it (it is not part of this
repository). Show the full text and get the owner's approval before saving.

If there is already an `## [X.Y.Z] - Unreleased` or `## [Unreleased]` entry for
this release, complete it and change its heading to `## [X.Y.Z] - YYYY-MM-DD`.
Do not add a second entry.

### 4. Prepare on `dev`

Switch to `dev`. Never prepare on `main`. In order:

1. Save the approved changelog entry.
2. Follow [`update-package-version`](../update-package-version/SKILL.md).
3. Follow [`changelog-to-blog`](../changelog-to-blog/SKILL.md). Write in plain
   words for travel agents and travellers, with no developer or design jargon,
   and do not claim any testing that did not happen.

### 5. Checks

Run all of these yourself, even if the release touches no strings or icons:

```sh
npm run typecheck
npm test -- --run
npm run i18n:check
npm run brand:check
npm run build
```

The test run is heavy. If it runs out of memory, set
`NODE_OPTIONS=--max-old-space-size=4096` and add `--maxWorkers=2`.

Do not rely on `.githooks/pre-push`. It runs only when the clone's
`core.hooksPath` points to `.githooks`, and covers only typecheck and tests.
Stop on any failure.

### 6. Commit and push `dev`

Stage by file name (changelog, `package.json`, `package-lock.json`, the blog
post and any approved fix), commit as `chore(release): prepare vX.Y.Z`, then
`git push origin dev`. The owner's release request covers this push, not
`main`.

### 7. Preview

Wait for the "Cloudflare Pages" check on the pushed SHA to succeed:

```sh
gh api "repos/{owner}/{repo}/commits/<sha>/check-runs?filter=all"
```

Open <https://dev.travel-toolkit.pages.dev> and the post at `/blog/<slug>`,
where the slug is the post's filename without `.md`. A 200 can be the SPA
fallback, so check that the page `<title>` is the post title (HTML-escaped in
the source) or that `/sitemap.xml` lists the slug. If the preview returns
"Deployment Not Found" or old content, tell the owner and do not go live.

Give the owner the preview link and the full post text, and ask for a check on
a phone and a decision to go live. If anything changes, repeat steps 5 to 7.

### 8. Go live

Only on the owner's explicit yes. Fetch again; if `origin/dev` is no longer the
approved SHA, or `origin/main` has moved, stop and report. Then:

```sh
git switch main
git merge --ff-only origin/main
git merge --ff-only origin/dev
git push origin main
```

If a fast-forward or the push fails, stop. Do not force or create a merge
commit.

### 9. Verify live

- The production "Cloudflare Pages" check on the `main` SHA succeeds. The same
  SHA already carries the successful `dev` preview run, so wait for a new run,
  started after the `main` push, whose summary has no "Branch Preview URL".
- `https://travel-toolkit.pages.dev/sitemap.xml` contains the new slug.
- `/blog/<slug>` has the post title and the approved wording.
- `/` and `/trip` return 200.
- After `git fetch origin`,
  `git rev-list --left-right --count origin/main...origin/dev` prints `0 0`.

Report the released version, the SHA and each result.

## Rollback

Only with the owner's approval. Either roll back to a previous successful
deployment from the project's Deployments list in the Cloudflare dashboard, or
`git revert` the faulty commit on `main` and push. A dashboard rollback leaves
`main` unchanged, so the next push deploys it again. After a revert, bring
`dev` up to date with `main` before further work.
