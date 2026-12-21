# Deployment

The site is static: `npm run build` in `web/` writes `web/dist/`. Serve that folder from any static host. Nothing in it
needs a server, and the data file is part of the build.

## Cloudflare (Workers Builds)

Connect the repository in the Cloudflare dashboard (Workers & Pages, Create, Import a repository) with:

| Setting | Value |
|---|---|
| Project / Worker name | `deep-time-globe` (must match `web/wrangler.jsonc`) |
| Production branch | `main` |
| Root directory | `web` |
| Build command | `npm ci --ignore-scripts && npm run build` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch (preview) command | `npx wrangler versions upload` |
| Build variable | `NODE_VERSION` = `22` |

`web/wrangler.jsonc` tells Wrangler to publish `dist/`. Every push to `main` then redeploys.
`web/public/_headers` sets the cache rules: the hashed files in `assets/` are cached for a year, and `data/drift.bin`
is revalidated hourly.

Cloudflare Pages ("Looking to deploy Pages?" in the dashboard) also works: root directory `web`, same build command,
output directory `dist`. It reads the same `_headers` file.

The asset paths are relative (`base: './'`), so the same build also works from a sub-path such as GitHub Pages.

## Other hosts

Any static host works: upload `web/dist/`. Check each provider's current free-tier limits and terms before relying on
them; they change.
