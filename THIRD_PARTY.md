# Third-party notices

## Data

| What | Source | Licence |
|---|---|---|
| Plate rotations, coastline polygons (baked into `web/public/data/drift.bin`) | Merdith, A. S., Williams, S. E., Collins, A. S., Tetley, M. G., et al. (2021). *Extending full-plate tectonic models into deep time: Linking the Neoproterozoic and the Phanerozoic.* Earth-Science Reviews. EarthByte / GPlates. <https://doi.org/10.5281/zenodo.13635864> | CC BY 4.0 |

If you redistribute `drift.bin` (or a file built from the model), keep this attribution. The attribution string is also stored inside the file and shown on the page.

## Software

| Package | Used for | Licence |
|---|---|---|
| [three.js](https://threejs.org) | 3D rendering | MIT |
| [Vite](https://vite.dev), [Vitest](https://vitest.dev), [Playwright](https://playwright.dev), [TypeScript](https://www.typescriptlang.org), jsdom | Build and test tooling (dev only) | MIT / Apache-2.0 |
| [pygplates](https://www.gplates.org) | Reading the plate model in the pipeline | GPL-2.0 (used only to build the data file; not shipped) |
| [NumPy](https://numpy.org), [Shapely](https://shapely.readthedocs.io), [mapbox-earcut](https://github.com/skogler/mapbox_earcut_python) | Geometry in the pipeline | BSD-3-Clause / ISC |

The pipeline's output file is data, not a derivative work of the tools that produced it. Check the licences yourself before
redistributing anything beyond this repository's contents.
