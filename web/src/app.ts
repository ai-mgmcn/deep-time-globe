import { EVENTS } from './content/events';
import { ERUPTIONS, GLACIAL_DEPOSITS } from './content/climate';
import { GLACIAL_EASE, eruptionLevels, glacialLevels, iceAt, resolveSites, strongestSite } from './core/climate';
import { decodeRelief, type Relief } from './data/relief';
import { DataLoader, LoadAbortedError, type FetchLike } from './data/loader';
import type { DriftData } from './data/format';
import { vecToLonLat, type Vec3 } from './core/geo';
import { LandPicker } from './core/landPicker';
import { MAX_PINS } from './render/selectionLayer';
import { SpotTracker, meanDirection, type Spot } from './core/spots';
import { describeSpot } from './core/trackingText';
import { createFollowPanel } from './ui/followPanel';
import { FocusTracker } from './core/focus';
import { Lifecycle } from './core/lifecycle';
import { Orbit } from './core/orbit';
import { SpaceView } from './core/space';
import { Journey, motionPerStep, stepWeights, type Speed } from './core/pacing';
import { Player, type PlannerFn } from './core/player';
import { Globe, createWebGLRenderer, type RendererFactory } from './render/globe';
import { mountControls } from './ui/controls';
import { el } from './ui/dom';
import { attachPointerControls } from './ui/pointer';

export interface Scheduler {
  request(callback: (time: number) => void): number;
  cancel(handle: number): void;
}

export interface MountOptions {
  dataUrl?: string;
  /** Where the terrain file is. The globe is flat without it. */
  reliefUrl?: string;
  fetchImpl?: FetchLike;
  rendererFactory?: RendererFactory;
  scheduler?: Scheduler;
  /** Start playing as soon as the data is ready. */
  autoplay?: boolean;
  reducedMotion?: boolean;
  startAge?: number;
  speed?: Speed;
  /** Called once the globe is on screen. */
  onReady?: () => void;
}

export interface AppHandle {
  /** Resolves when the first frame is ready, or after an error message is shown. */
  ready: Promise<void>;
  dispose(): void;
  /** For tests and debugging: what is alive right now. */
  diagnostics(): { disposed: boolean; running: boolean; gpu: { geometries: number; textures: number } | null; player: Player | null };
}

const MIN_START = 10;
const DEFAULT_START = 250;
const MAX_FRAME_SECONDS = 0.1;
/** How quickly the view follows the land someone is following, per second. */
const FOLLOW_RATE = 1.6;
/** How far the camera sits from the Sun in the wide view. */
const WIDE_DISTANCE = 88;

const browserScheduler: Scheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

export function mount(root: HTMLElement, options: MountOptions = {}): AppHandle {
  const lifecycle = new Lifecycle();
  const scheduler = options.scheduler ?? browserScheduler;
  const loader = new DataLoader(options.fetchImpl);
  lifecycle.add(() => loader.dispose());
  // The terrain is optional: it arrives whenever it arrives, and if it never does the land is simply flat.
  const reliefLoader = new DataLoader<Relief>(options.fetchImpl, decodeRelief);
  lifecycle.add(() => reliefLoader.dispose());
  let relief: Relief | null = null;

  root.replaceChildren();
  root.classList.add('drift');
  lifecycle.add(() => {
    root.replaceChildren();
    root.classList.remove('drift');
    delete root.dataset['state'];
    delete root.dataset['view'];
  });

  const canvas = el('canvas', { class: 'globe', tabindex: 0, 'aria-label': 'A 3D globe showing the continents moving. Drag to turn it, scroll to zoom, double tap to zoom in.' });
  const status = el('div', { class: 'status', role: 'status' }, 'Loading the Earth…');
  const brand = el('header', { class: 'brand' }, el('h1', {}, 'Deep Time Globe'), el('p', {}, 'Watch the continents move'));
  const footer = el(
    'footer',
    { class: 'credits' },
    'Plate model: Merdith et al. 2021 (CC BY 4.0). Older than 540 million years is less certain. Ice, lava and mountains are simplified.',
  );
  const scaleNote = el('p', { class: 'scale-note' }, 'Planet sizes and distances are not to scale. Only Earth has a story so far.');
  root.append(canvas, brand, status, footer, scaleNote);

  let globe: Globe | null = null;
  let player: Player | null = null;
  let frameHandle: number | null = null;
  let running = false;

  const fail = (message: string) => {
    if (lifecycle.disposed) return;
    const retry = el('button', { type: 'button', class: 'retry' }, 'Try again');
    status.replaceChildren(message, ' ', retry);
    status.classList.add('error');
    // The button is replaced the next time the status changes, and its listener goes with it.
    retry.addEventListener(
      'click',
      () => {
        status.classList.remove('error');
        status.textContent = 'Loading the Earth…';
        void start();
      },
      { once: true },
    );
  };

  const build = (data: DriftData): void => {
    const reduced = options.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    let created: Globe;
    try {
      created = new Globe(canvas, data, options.rendererFactory ?? createWebGLRenderer);
    } catch {
      fail('Your browser could not start 3D graphics, so the globe cannot be shown.');
      return;
    }
    globe = created;
    lifecycle.add(() => created.dispose());
    if (relief) created.setRelief(relief);

    const weights = stepWeights(motionPerStep(data), data.step, EVENTS);
    const plan: PlannerFn = (startAge, duration) => new Journey(startAge, duration, data.step, weights);
    const created2 = new Player(plan, {
      startAge: options.startAge ?? DEFAULT_START,
      speed: options.speed ?? 'normal',
      minStart: MIN_START,
      maxStart: data.maxAge,
    });
    player = created2;
    lifecycle.add(() => created2.dispose());

    const focusTracker = new FocusTracker(data);
    const orbit = new Orbit(20, 18);
    orbit.setAutoRotate(!reduced);
    // The wide view: Earth circling the Sun. It opens there and glides in to Earth.
    const wide = new Orbit(35, 32);
    wide.setFit(WIDE_DISTANCE);
    wide.setSurfaceRadius(30);
    wide.setAutoRotate(!reduced);
    const view = new SpaceView(!reduced);
    view.set(false);
    // Defined as a function so it can be used by the controls and by the zoom limits.
    function setSpace(inSpace: boolean): void {
      if (view.inSpace === inSpace) return;
      view.set(inSpace);
      orbit.endDrag();
      wide.endDrag();
      controls.setInSpace(inSpace);
    }
    const firstFocus = focusTracker.focusAt(created2.snapshot().age);
    if (firstFocus) orbit.snapTo(firstFocus.lon, firstFocus.lat);

    // Following land: tap the globe to pick the piece of land under the finger. Its plate glows and a pin
    // sits on the spot. Tap again to let go. A piece of land is one plate's coast polygon; spots are only numbered.
    const tracker = new SpotTracker(data);
    const landPicker = new LandPicker(data);
    // Where each volcanic province is on today's map and which plate carries it.
    const pickPlate = (point: Vec3): number | null => landPicker.pick(point, 0)?.plate ?? null;
    const lavaSites = resolveSites(pickPlate);
    // The same for the places where ice has left its mark in the cold episodes.
    const glacialSites = resolveSites(pickPlate, GLACIAL_DEPOSITS);
    // Filled again every frame, so that a frame allocates nothing for them.
    const lavaLevels = new Float32Array(ERUPTIONS.length);
    const iceLevels = new Float32Array(GLACIAL_DEPOSITS.length);
    const followed: Array<{ id: number; spot: Spot }> = [];
    let nextId = 1;
    let shownAge = Number.NaN;
    const refreshFollowed = (): void => {
      created.setTracked(followed.map((f) => f.spot.plate));
      shownAge = Number.NaN;
      if (followed.length === 0) {
        created.setPins([]);
        panel.show([]);
      } else {
        orbit.setFollowRate(FOLLOW_RATE);
      }
    };
    const panel = createFollowPanel({
      onRemove: (id) => {
        const at = followed.findIndex((f) => f.id === id);
        if (at >= 0) followed.splice(at, 1);
        refreshFollowed();
      },
      onClear: () => {
        followed.length = 0;
        refreshFollowed();
      },
    });
    const onTap = (clientX: number, clientY: number): void => {
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      const point = created.pointOnEarth(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
      if (!point) return;
      const hit = landPicker.pick(point, created2.snapshot().age);
      if (!hit) return;
      const same = followed.findIndex((f) => f.spot.plate === hit.plate);
      if (same >= 0) followed.splice(same, 1);
      else if (followed.length < MAX_PINS) followed.push({ id: nextId++, spot: hit });
      refreshFollowed();
    };

    let knownStart = created2.snapshot().startAge;
    lifecycle.add(
      created2.subscribe((snap) => {
        // Picking a new starting point swings the view over to where the land is.
        if (snap.startAge !== knownStart) {
          knownStart = snap.startAge;
          orbit.setFollowRate(3);
          orbit.followNow();
        } else if (snap.state === 'playing') {
          orbit.setFollowRate(followed.length > 0 ? FOLLOW_RATE : 0.8);
        }
      }),
    );
    attachPointerControls(canvas, () => (view.inSpace ? wide : orbit), lifecycle, onTap);
    const controls = mountControls(root, created2, lifecycle, {
      minStart: MIN_START,
      maxStart: data.maxAge,
      onGhostChange: (visible) => created.setGhostVisible(visible),
      onSpaceToggle: () => setSpace(!view.inSpace),
      onLayersChange: (layers) => created.setLayers(layers),
      follow: panel.element,
    });

    // Zooming out past the end goes to the solar system; zooming in past the end of that comes back.
    orbit.onLimit = (direction) => direction === 1 && setSpace(true);
    wide.onLimit = (direction) => direction === -1 && setSpace(false);
    controls.setInSpace(view.inSpace);

    const resize = () => {
      const { clientWidth, clientHeight } = root;
      if (clientWidth > 0 && clientHeight > 0) {
        created.resize(clientWidth, clientHeight, window.devicePixelRatio || 1);
        orbit.setAspect(clientWidth / clientHeight);
        orbit.setViewport(clientHeight);
        wide.setViewport(clientHeight);
      }
    };
    resize();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(resize);
      observer.observe(root);
      lifecycle.add(() => observer.disconnect());
    } else {
      lifecycle.listen(window, 'resize', resize);
    }

    let last: number | null = null;
    const frame = (time: number) => {
      frameHandle = null;
      if (lifecycle.disposed) return;
      const dt = last === null ? 0 : Math.min(Math.max((time - last) / 1000, 0), MAX_FRAME_SECONDS);
      last = time;
      created2.tick(dt);
      view.update(dt);
      // 'earth' when close, 'space' in the wide view, 'moving' in between: lets tests and styles tell them apart.
      const where = view.amount === 0 ? 'earth' : view.amount === 1 ? 'space' : 'moving';
      if (root.dataset['view'] !== where) root.dataset['view'] = where;
      const snap = created2.snapshot();
      const levels = eruptionLevels(snap.age, ERUPTIONS, lavaLevels);
      if (followed.length > 0) {
        const vectors: Vec3[] = followed.map((f) => tracker.vectorAt(f.spot, snap.age));
        created.setPins(vectors);
        const middle = meanDirection(vectors) ?? vectors[vectors.length - 1]!;
        orbit.setFocus(vecToLonLat(middle[0], middle[1], middle[2]));
        // The words only change when the shown age does.
        const rounded = Math.round(snap.age);
        if (rounded !== shownAge) {
          shownAge = rounded;
          panel.show(followed.map((f) => describeSpot(f.id, tracker.lonLatAt(f.spot, snap.age), tracker.lonLatAt(f.spot, 0), snap.age)));
        }
      } else {
        // While a province is erupting, the view turns to it; otherwise it follows the land as a whole.
        const erupting = strongestSite(lavaSites, levels);
        orbit.setFocus(erupting ? vecToLonLat(...tracker.vectorAt(erupting, snap.age)) : focusTracker.focusAt(snap.age));
      }
      orbit.update(dt);
      wide.update(dt);
      created.setAge(snap.age);
      created.setClimate(iceAt(snap.age), lavaSites, levels, glacialSites, glacialLevels(snap.age, GLACIAL_DEPOSITS, GLACIAL_EASE, iceLevels));
      created.tick(dt);
      created.setSpace(view.amount, view.angle);
      created.render(orbit, wide);
      frameHandle = scheduler.request(frame);
    };
    running = true;
    frameHandle = scheduler.request(frame);
    lifecycle.add(() => {
      running = false;
      if (frameHandle !== null) scheduler.cancel(frameHandle);
      frameHandle = null;
    });

    status.remove();
    if ((options.autoplay ?? true) && !reduced) created2.play();
    options.onReady?.();
  };

  // Asked for once, whether it is still on its way or has arrived; only a failure lets the next attempt ask again.
  let reliefRequested = false;
  const loadRelief = async (): Promise<void> => {
    if (reliefRequested) return;
    reliefRequested = true;
    try {
      // Disposing the app aborts this load, so a terrain file that arrives late is never used.
      const loaded = await reliefLoader.load(options.reliefUrl ?? `${import.meta.env.BASE_URL}data/relief.bin`);
      relief = loaded;
      globe?.setRelief(loaded);
    } catch {
      // Aborted, missing or damaged: carry on with flat land (and let a later attempt try again).
      reliefRequested = false;
    }
  };

  const start = async (): Promise<void> => {
    try {
      const loading = loader.load(options.dataUrl ?? `${import.meta.env.BASE_URL}data/drift.bin`);
      void loadRelief();
      const data = await loading;
      if (lifecycle.disposed) return;
      build(data);
    } catch (error) {
      if (error instanceof LoadAbortedError) return;
      fail('The map data could not be loaded. Please check your connection.');
    }
  };

  const ready = start();

  return {
    ready,
    dispose: () => lifecycle.dispose(),
    diagnostics: () => ({ disposed: lifecycle.disposed, running, gpu: globe ? globe.gpuStats() : null, player }),
  };
}
