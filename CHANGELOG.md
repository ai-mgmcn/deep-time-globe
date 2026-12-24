# Changelog

## Unreleased

- Terrain: today's land heights (NOAA ETOPO 2022) raise the land and light it by slope, softened and lowered for older times.
- Ice ages (Late Ordovician, Late Paleozoic, Antarctic and Greenland), Snowball Earth drawn as patches at the known glacial deposits, and the great lava floods, each with its source in `web/src/content/climate.ts`, and two new moments, "Fire along the seam" and "The first great cold".
- The oldest land is bare until plants spread (about 470 to 360 million years ago).
- The Sun and the other planets are solid, so nothing shows through them.
- Switches for terrain and for ice and lava.

## 0.1.0

First release.

- 3D globe of plate motion from 1000 million years ago to today, driven by the Merdith et al. (2021) model.
- A row of historical moments, each with a short story; choosing one shows the Earth as it was then. Plus a start-time slider, three speeds, play / pause / replay, progress bar, even pacing with slow-downs at notable moments.
- Land fades in and out instead of popping.
- Tap land on the globe to follow it: glowing plate, pin, and a card with where it was and how far from today. Many at once.
- Solar-system view with the other planets and a Milky Way; opens there and glides in to Earth.
- Finger-exact dragging, smooth wheel / pinch zoom, keyboard control, collapsible control panel, phone layout, reduced-motion support.
- Python pipeline, unit tests (pytest, vitest, 95% gates) and browser tests in real Chrome, including a mount / dispose leak test.
