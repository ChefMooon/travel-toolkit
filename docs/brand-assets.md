# Brand assets

The brand mark has one editable source and one generated PNG set. The SVG is the
source of truth; the PNGs are build artifacts that are committed because
non-bundler consumers (app icons, installers, READMEs, sharing previews) cannot
run the generator.

## Source

| Asset | Path |
| --- | --- |
| Current mark | [`../public/favicon.svg`](../public/favicon.svg) |

## Generated PNGs

`scripts/generate-brand-pngs.mjs` renders every file below from the SVG. Do not
edit these by hand; their names and sizes are declared once in the script's
`OUTPUTS` manifest.

| Output | Size | Background | Used by |
| --- | --- | --- | --- |
| `icon-192.png` | 192 | Transparent | Web app manifest, `purpose: any` |
| `icon-512.png` | 512 | Transparent | Web app manifest, `purpose: any` |
| `icon-512-maskable.png` | 512 | Backplate | Web app manifest, `purpose: maskable` |
| `apple-touch-icon.png` | 180 | Backplate | iOS home screen |
| `logo-1024.png` | 1024 | Transparent | README, docs |
| `og-image.png` | 1200x630 | Card background | `og:image` link previews |

All live in `public/brand/`.

The `og:image`, `og:url`, and canonical URLs in `index.html` are absolute
(`https://travel-toolkit.pages.dev`), because link-preview crawlers do not resolve relative URLs.
`index.html` is the only place the origin is written; update those three tags
when the production domain changes. Favicon, touch icon, and manifest icons stay
root-relative.

## Commands

- `npm run brand:png` regenerates the PNG set after an SVG change.
- `npm run brand:check` fails if a committed PNG does not match the SVG, is
  missing, or is not declared in the manifest.

Run `brand:png`, then review the diff before committing. `brand:check` compares
re-encoded bytes, so a `sharp` major upgrade can rewrite the files without any
visual change; regenerate and commit when that happens.

## Rules

- Keep the artwork's shapes and colors unchanged.
- Render at the target size from the vector. Never upscale an existing PNG, and
  never derive one output from another.
- A maskable icon must keep its content inside a centered circle 80% of the icon
  wide, because launchers crop to circles, squircles, and rounded squares. The
  script measures the artwork from pixels and insets it when needed, printing
  the result. Re-check this whenever the artwork changes.
- Icons that sit on an unknown background use the backplated variants. iOS in
  particular renders transparent `apple-touch-icon` pixels as black.
- Do not add a wordmark, shadow, gradient, outline, or per-shape recolor to the
  source SVG.

## Shipping a new mark version

1. Add the new SVG beside the current file; keep the old version on disk rather
   than deleting it.
2. Point `SOURCE` in `scripts/generate-brand-pngs.mjs` and the favicon `<link>`
   in `index.html` at the new file, and update any shared import of the mark.
3. Run `npm run brand:png` and inspect the maskable inset it reports.
4. Update the table above.

Run `/asset-verify` for a full audit of the icons, manifest, and tags.
