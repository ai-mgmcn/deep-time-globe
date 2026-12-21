# Deployment

The site is static: `npm run build` in `web/` writes `web/dist/`. Serve that folder from any static host. Nothing in it
needs a server, and the data file is part of the build.

## Cloudflare Pages

Connect the repository in the Cloudflare dashboard (Workers & Pages, Create, Pages, Connect to Git) with:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Root directory | `web` |
| Build command | `npm ci --ignore-scripts && npm run build` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION` = `22` |

Every push to `main` then redeploys. `web/public/_headers` sets the cache rules: the hashed files in `assets/` are
cached for a year, and `data/drift.bin` is revalidated hourly.

The asset paths are relative (`base: './'`), so the same build also works from a sub-path such as GitHub Pages.

## Other hosts

Any static host works: upload `web/dist/`. Check each provider's current free-tier limits and terms before relying on
them; they change.
