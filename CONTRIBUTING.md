# Contributing to Deep Time Globe

Thanks for helping. Bug reports, fixes, small features and wording improvements are all welcome.

## Quick start

```bash
git clone https://github.com/OWNER/deep-time-globe.git && cd deep-time-globe/web
npm install
npm run dev                      # http://localhost:5173
```

The baked data file is in the repository, so you only need Node 22+. To change the data pipeline you also need Python 3.11+
(see "Rebuilding the data" in the [README](README.md)).

## Before you open a pull request

Run all of these; CI runs the first four.

```bash
cd web
npm run typecheck
npm test                          # unit tests, 95% coverage gate
npm run build
(cd ../pipeline && ../.venv/bin/python -I -m pytest -q)   # if you touched pipeline/
npm run e2e                       # browser tests in real Chrome; stop the dev server first
```

- **Add tests with your change.** A new behaviour needs a test; a bug fix needs a test that fails without the fix.
  Keep the coverage gates at 95% or better. Logic belongs in small modules that tests can reach, and DOM / WebGL glue stays thin.
- **No leaks.** Anything you attach (event listener, observer, animation frame, timer, GPU geometry, material or texture) must be
  registered with a `Lifecycle` (`web/src/core/lifecycle.ts`) or tracked by `Globe`, and released on dispose. The browser leak test
  (`web/e2e/leaks.spec.ts`) and the dispose-count unit tests will tell you if something is left behind.
- **No races.** Use `DataLoader` for fetches (a newer request cancels an older one). There is one animation-frame loop; do not add another.
- **Plain language in the interface.** Write for people who have never heard of plate tectonics: "million years ago", not "Ma".
  All user-facing text is English.
- **Keep the page light.** No new runtime dependencies without a good reason; the data file should stay a few MB.
- **Look at it.** For visual changes, check the result in a real browser (desktop and a phone-sized window) and attach a screenshot or short clip.

## Project layout

| Path | What |
|---|---|
| `pipeline/` | Python: bakes the plate model into `web/public/data/drift.bin` and today's terrain into `relief.bin` (tests in `pipeline/tests`) |
| `web/src/content/` | Words and facts: moments and stories (`events.ts`), ice ages and lava floods with their sources (`climate.ts`) |
| `web/src/core/` | Pure logic: playback, pacing, orbit camera, picking, fading (unit tested) |
| `web/src/render/` | three.js scene and shaders |
| `web/src/ui/` | DOM controls |
| `web/src/app.ts` | Wires everything together; one `mount()` and one `dispose()` |
| `web/tests/`, `web/e2e/` | Unit tests (vitest) and browser tests (Playwright) |
| `tools/` | Scripts that are not part of the app (model sanity check) |

## Data and licences

`drift.bin` is derived from the Merdith et al. (2021) model (CC BY 4.0) and `relief.bin` from NOAA's ETOPO 2022 (public domain). If you replace the model, update the attribution in
`pipeline/drift_pipeline/build.py`, [README](README.md) and [THIRD_PARTY.md](THIRD_PARTY.md). A new ice age or lava flood needs a source: add it to `web/src/content/climate.ts` with the reference, and keep to episodes that left geological evidence. Treat anything you download as untrusted: do not run scripts that
come with it, and run the pipeline with `python -I`.

## Commit messages and pull requests

Short imperative subject ("Fade land in over 18 million years"), a few lines of why if it is not obvious. One topic per pull request.
By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
