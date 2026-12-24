<div align="center">

# 🌍 Deep Time Globe

**Watch the continents move across a 3D globe, from a billion years ago to today.**<br>
Pick a moment, press Play, and tap any piece of land to follow it through time.

*We are tiny humans on a slow-moving shell of rock, and every coast we love has been travelling since long before us.<br>
This is a small window onto that journey.*

[![CI](https://github.com/OWNER/deep-time-globe/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/deep-time-globe/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![three.js](https://img.shields.io/badge/three.js-WebGL-black)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Third-party notices](THIRD_PARTY.md)

<a href="docs/demo.gif"><img src="docs/demo.gif" width="760" alt="Deep Time Globe demo: the globe jumps between moments (southern ice 300 million years ago, lava flooding the Atlantic rift 201 million years ago, the dinosaurs' end, Pangaea), then land is tapped and glows, and Play carries it forward to today"></a>

</div>

> **It is a model, not a photograph.** Plate shapes and motions come from a published reconstruction. Older than about
> 540 million years it is much less certain, and the interface says so.

## ✨ Highlights

| | |
|---|---|
| 💫 **Moments with a story** | A row of moments from 35 to 1000 million years ago ("India meets Asia", "Pangaea", "Snowball Earth", ...). Choose one to see the Earth as it was, with a short story beside it. |
| ▶️ **Press Play** | Play from any moment, or from anywhere on the 10 to 1000 million year slider, at one of three speeds: Calm, Normal, Fast. |
| 👆 **Tap land to follow it** | Tap a piece of land on the globe: it glows, a pin marks the spot, and a card says where it was and how far that is from today. Tap more to follow many at once. |
| ⏪ **Drag time back, play it forward** | Slide the start back and the followed land moves with it; press Play to watch it travel to its place today. |
| 🎬 **Even pacing** | Plates move at very different speeds, so the animation spends more time where more land moves, lingers on a few notable moments and eases in and out. |
| ⛰️ **Land with terrain** | Mountains and plateaus rise from the globe, carried along by the plates. Today's terrain is used and softened for older times, because nobody knows the shape of ancient mountains. |
| ❄️ **Ice ages and lava floods** | Ice sheets spread and retreat as the climate record says (Snowball Earth is drawn only where glacial deposits of that age have been found), and the great lava floods (Siberian Traps, Deccan Traps and others) glow where and when they erupted. Both can be switched off. |
| 🌗 **Land fades, never pops** | Land that appears or disappears in the model fades over a few million years of model time. |
| 🪐 **Zoom out to the solar system** | The page opens on Earth circling the Sun with the other planets, then glides in. Scroll past the farthest zoom (or press *Zoom out*) to go back out. Sizes and distances are not to scale. |
| 🖐️ **Natural controls** | The land under your finger stays under it while you drag; wheel and pinch zoom smoothly; with the globe focused, arrow keys turn it and `+` / `-` zoom. The control panel can be tucked away. |
| 📱 **Phones and reduced motion** | Bottom sheet on phones; `prefers-reduced-motion` stops the automatic movement. |
| 🧹 **No leaks** | Every GPU resource, listener and animation frame is released on dispose, and a browser test mounts and tears the app down 28 times to prove it. |

## 🚀 Try it locally

You need Node 22 or newer. The baked data file is already in the repository.

```bash
git clone https://github.com/OWNER/deep-time-globe.git && cd deep-time-globe/web
npm install
npm run dev            # http://localhost:5173
```

Production build: `npm run build` (output in `web/dist`; serve it from any static host). Hosting steps for Cloudflare Pages are in [docs/deployment.md](docs/deployment.md).

## 🧭 How it works

```
Merdith et al. 2021 plate model        pipeline/ (Python, run once)         web/ (TypeScript, in the browser)
  .rot rotations  ----------------->   one unit quaternion per plate   --->  turns every plate with a vertex
  .gpml coastlines                     per 5 Myr, merged polygons,            shader, blending (slerp) between
                                       triangle meshes                        the baked steps
                                       -> web/public/data/drift.bin
```

- **Data.** Rotations every 5 million years for about 400 plates, and the land and coastline meshes that ride on them,
  baked into one 2.5 MB file. The browser blends between steps, so motion is continuous.
- **Terrain.** A 2 MB world map of land heights (NOAA ETOPO 2022) is read on the graphics card: the land mesh is cut into
  small triangles and each point is raised by the height of the place it came from, then lit from the slope. For older
  times the map is blurred and lowered (`web/src/core/relief.ts`).
- **Ice and lava.** `web/src/content/climate.ts` lists the ice lines, the places with glacial deposits and the lava
  provinces, each with its sources. The later ice ages are a line of latitude with a ragged edge; the Snowball Earth
  episodes are patches at the known deposits, and lava is a glowing patch. The patches are fixed to the plate that carries the place.
- **Tapping land.** A tap is turned into a point on the globe, rotated back into each plate's own frame and tested
  against that plate's triangles (`web/src/core/landPicker.ts`). The pin is stored in the plate's frame, so any age gives its position.
- **Pacing.** Screen time is spent where more land is moving, with slow-downs at notable moments
  (`web/src/core/pacing.ts`). Speeds are "how long a 500 million year trip takes": Calm 90 s, Normal 45 s, Fast 20 s.
- **Camera.** When you are not dragging, the view eases toward where most of the land (or the followed land) is.

## 🔁 Rebuilding the data

Only needed if you change the pipeline or want a different model.

```bash
python3 -m venv .venv
.venv/bin/pip install -e "pipeline[test]"

mkdir -p data/raw
curl -L -o data/raw/merdith.zip \
  "https://zenodo.org/api/records/13635864/files/Merdith_etal_2021_ESR_v1.2.4.zip/content"
unzip -q data/raw/merdith.zip -d data/raw/merdith

.venv/bin/python -I -m drift_pipeline \
  --model-dir data/raw/merdith --out web/public/data/drift.bin
```

The terrain file is built separately from NOAA's ETOPO 2022 (the 60 arc-second bedrock GeoTIFF, found through the
[NCEI ETOPO 2022 page](https://www.ncei.noaa.gov/products/etopo-global-relief-model)):

```bash
.venv/bin/pip install -e "pipeline[relief]"
.venv/bin/python -I -m drift_pipeline.relief \
  --source data/raw/etopo/ETOPO_2022_v1_60s_N90W180_bed.tif --out web/public/data/relief.bin
```

`--model-dir` is the unzipped model folder that holds `Rotations` and `Coastlines`; adjust the path if the zip unpacks one
level deeper. The file format is documented in `pipeline/drift_pipeline/binfmt.py` and decoded by `web/src/data/format.ts`.
A tiny hand-written file (`web/tests/fixtures/tiny.drift.bin`) is read by both the Python and the TypeScript tests, so the
two sides cannot drift apart.

`tools/verify_model.py` compares the model's output with well-known published values (plate speeds, India's journey north,
the Atlantic closing) as a sanity check.

## 🛠️ Commands

```bash
# web/
npm run dev            # dev server on :5173
npm run typecheck      # tsc --noEmit
npm test               # unit tests (vitest), 95% coverage gate
npm run e2e            # browser tests in real Chrome with real WebGL (stop the dev server first)
npm run build          # type-check + production build into dist/

# repository root
(cd pipeline && ../.venv/bin/python -I -m pytest -q)   # pipeline tests, 95% coverage gate
```

The end-to-end tests need a real GPU: with software rendering the globe runs at a few frames per second and the
time-based checks fail. That is why CI runs them only on demand (see `.github/workflows/e2e.yml`).

## 📌 Good to know

- Plates are rigid. Real continents deform (India squashing into Asia, for example) and ocean floor is created and destroyed;
  Deep Time Globe shows today's coastlines carried by the plate model.
- Older than about 540 million years the model is much less certain. It is also not meant for the last 5 million years.
- Land may have been under the sea at the time; the card for followed land says so.
- Terrain is today's, carried back and softened with age. Ancient mountains and plateaus were different, and the
  Himalaya, for one, did not exist for most of the story.
- Ice is drawn as a ragged line of latitude chosen from where ice left its mark (or, for Snowball Earth, as patches at
  the known deposits), and lava as a round patch. Real ice edges and lava fields had other shapes, and whether the whole
  sea froze in Snowball Earth is still argued, so no sea ice is drawn then. Only episodes with geological evidence are
  drawn; the sources are listed at the top of `web/src/content/climate.ts`.
- Land is bare before about 470 million years ago and greens as plants spread; the colours are otherwise decoration.
- The short captions for notable moments (`web/src/content/events.ts`) are approximate.

## 🤝 Contributing

Bug reports, fixes and ideas are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## 📜 Credits and license

The code is under the [MIT License](LICENSE).

- Plate model: Merdith, A. S. et al. (2021), "Extending full-plate tectonic models into deep time: Linking the
  Neoproterozoic and the Phanerozoic", *Earth-Science Reviews*. EarthByte / GPlates. CC BY 4.0.
  <https://doi.org/10.5281/zenodo.13635864>. `web/public/data/drift.bin` is derived from it, so keep this credit if you
  redistribute the file.
- [three.js](https://threejs.org) (MIT), [pygplates](https://www.gplates.org), shapely, mapbox-earcut. More in [THIRD_PARTY.md](THIRD_PARTY.md).
