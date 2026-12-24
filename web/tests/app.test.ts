import type * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type MountOptions } from '../src/app';
import type { FetchLike } from '../src/data/loader';
import { LandPicker } from '../src/core/landPicker';
import { Globe } from '../src/render/globe';
import { MAX_PINS } from '../src/render/selectionLayer';
import { FakeScheduler, encode, fixtureBuffer, goodMeta, goodSections, stubRenderer, trackListeners, type StubRenderer } from './helpers';

const okResponse = () => ({ ok: true, status: 200, arrayBuffer: async () => fixtureBuffer() });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

function makeRoot(width = 800, height = 600): HTMLElement {
  const root = document.createElement('div');
  Object.defineProperty(root, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(root, 'clientHeight', { value: height, configurable: true });
  document.body.append(root);
  return root;
}

function setup(overrides: Partial<MountOptions> = {}) {
  const root = makeRoot();
  const scheduler = new FakeScheduler();
  const renderers: StubRenderer[] = [];
  const fetchImpl = vi.fn<FetchLike>(async () => okResponse());
  const handle = mount(root, {
    dataUrl: '/data.bin',
    fetchImpl,
    rendererFactory: () => {
      const renderer = stubRenderer();
      renderers.push(renderer);
      return renderer;
    },
    scheduler,
    reducedMotion: false,
    ...overrides,
  });
  return { root, scheduler, renderers, fetchImpl, handle };
}

const text = (root: HTMLElement, selector: string) => root.querySelector(selector)?.textContent ?? null;

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mount', () => {
  it('shows a loading message, then the globe and the controls', async () => {
    const { root, handle } = setup();
    expect(text(root, '.status')).toBe('Loading the Earth…');
    expect(root.classList.contains('drift')).toBe(true);
    await handle.ready;
    expect(root.querySelector('.status')).toBeNull();
    expect(root.querySelector('canvas.globe')).not.toBeNull();
    expect(root.querySelector('.panel')).not.toBeNull();
    expect(text(root, '.credits')).toContain('Merdith');
  });

  it('starts playing on its own and tells the caller when it is ready', async () => {
    const onReady = vi.fn();
    const { root, handle } = setup({ onReady });
    await handle.ready;
    expect(onReady).toHaveBeenCalledOnce();
    expect(root.dataset['state']).toBe('playing');
    expect(handle.diagnostics().player?.snapshot().state).toBe('playing');
  });

  it('does not start by itself when asked not to, or when motion is reduced', async () => {
    const a = setup({ autoplay: false });
    await a.handle.ready;
    expect(a.root.dataset['state']).toBe('idle');
    const b = setup({ reducedMotion: true });
    await b.handle.ready;
    expect(b.root.dataset['state']).toBe('idle');
  });

  it('asks the browser whether the person prefers reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { root, handle } = setup({ reducedMotion: undefined as unknown as boolean });
    await handle.ready;
    expect(root.dataset['state']).toBe('idle');
  });

  it('fetches from the site base path by default', async () => {
    const { fetchImpl, handle } = setup({ dataUrl: undefined as unknown as string });
    await handle.ready;
    expect(fetchImpl.mock.calls[0]![0]).toBe(`${import.meta.env.BASE_URL}data/drift.bin`);
  });
});

describe('frame loop', () => {
  it('runs exactly one loop, rendering every frame and moving time forward', async () => {
    const { root, scheduler, renderers, handle } = setup();
    await handle.ready;
    expect(scheduler.pending.size).toBe(1);
    scheduler.step(0);
    const first = text(root, '.age');
    for (let i = 1; i <= 120; i++) {
      scheduler.step(i * 16);
      expect(scheduler.pending.size).toBe(1);
    }
    expect(renderers[0]!.render).toHaveBeenCalledTimes(121);
    expect(text(root, '.age')).not.toBe(first);
    expect(handle.diagnostics().running).toBe(true);
  });

  it('keeps drawing while paused but the age stands still', async () => {
    const { root, scheduler, renderers, handle } = setup();
    await handle.ready;
    scheduler.step(0);
    scheduler.step(16);
    root.querySelector<HTMLButtonElement>('.play')!.click();
    const age = text(root, '.age');
    const drawn = renderers[0]!.render.mock.calls.length;
    for (let i = 2; i < 30; i++) scheduler.step(i * 16);
    expect(text(root, '.age')).toBe(age);
    expect(renderers[0]!.render.mock.calls.length).toBe(drawn + 28);
  });

  it('treats a long gap, like a hidden tab, as one ordinary frame', async () => {
    const a = setup();
    const b = setup();
    await a.handle.ready;
    await b.handle.ready;
    a.scheduler.step(0);
    a.scheduler.step(60_000);
    b.scheduler.step(0);
    b.scheduler.step(100);
    expect(text(a.root, '.age')).toBe(text(b.root, '.age'));
    a.scheduler.step(59_000); // time going backwards is harmless too
    expect(a.handle.diagnostics().player?.snapshot().age).toBeGreaterThanOrEqual(0);
  });

  it('shows the finished trip as Today and offers a replay', async () => {
    const { root, scheduler, handle } = setup();
    await handle.ready;
    for (let i = 0; i < 700; i++) scheduler.step(i * 20);
    expect(text(root, '.age')).toBe('Today');
    expect(text(root, '.play')).toBe('Replay');
  });

  it('uses the browser animation frame by default and cancels it on dispose', async () => {
    const request = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(42);
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const root = makeRoot();
    const handle = mount(root, { dataUrl: '/d', fetchImpl: async () => okResponse(), rendererFactory: () => stubRenderer(), reducedMotion: false });
    await handle.ready;
    expect(request).toHaveBeenCalledOnce();
    handle.dispose();
    expect(cancel).toHaveBeenCalledWith(42);
  });
});

describe('controls wiring', () => {
  it('the coastline toggle reaches the globe', async () => {
    const { root, renderers, scheduler, handle } = setup();
    await handle.ready;
    scheduler.step(0);
    const scene = renderers[0]!.render.mock.calls[0]![0] as THREE.Scene;
    let ghost: THREE.Object3D | undefined;
    scene.traverse((object) => {
      if ((object as THREE.LineSegments).isLineSegments && !object.visible) ghost = object; // the only outline that starts hidden
    });
    expect(ghost).toBeDefined();
    root.querySelector<HTMLButtonElement>('.ghost-toggle:not(.space-toggle)')!.click();
    expect(ghost!.visible).toBe(true);
  });

  it('picking a start swings the view over to the land', async () => {
    const { root, scheduler, handle } = setup({ autoplay: false });
    await handle.ready;
    scheduler.step(0);
    const slider = root.querySelector<HTMLInputElement>('.slider')!;
    slider.value = '10';
    slider.dispatchEvent(new Event('input'));
    for (let i = 1; i < 30; i++) scheduler.step(i * 16);
    expect(text(root, '.age')).toBe('10 million years ago');
    // speed changes while playing do not disturb the view logic
    root.querySelector<HTMLButtonElement>('.play')!.click();
    root.querySelectorAll<HTMLButtonElement>('.segment')[2]!.click();
    scheduler.step(1000);
    expect(root.dataset['state']).toBe('playing');
  });
});

describe('resizing', () => {
  it('follows the size of the page with a ResizeObserver, and lets go on dispose', async () => {
    const instances: Array<{ callback: () => void; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(public callback: () => void) {
          instances.push(this);
        }
      },
    );
    const { root, renderers, handle } = setup();
    await handle.ready;
    expect(renderers[0]!.setSize).toHaveBeenCalledWith(800, 600, false);
    Object.defineProperty(root, 'clientWidth', { value: 400, configurable: true });
    instances[0]!.callback();
    expect(renderers[0]!.setSize).toHaveBeenLastCalledWith(400, 600, false);
    handle.dispose();
    expect(instances[0]!.disconnect).toHaveBeenCalledOnce();
  });

  it('falls back to the window resize event, and removes it on dispose', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const tracker = trackListeners();
    try {
      const { renderers, handle } = setup();
      await handle.ready;
      window.dispatchEvent(new Event('resize'));
      expect(renderers[0]!.setSize).toHaveBeenCalledTimes(2);
      handle.dispose();
      expect(tracker.leaked()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it('skips drawing sizes of zero', async () => {
    const root = makeRoot(0, 0);
    const renderer = stubRenderer();
    const handle = mount(root, { dataUrl: '/d', fetchImpl: async () => okResponse(), rendererFactory: () => renderer, scheduler: new FakeScheduler(), reducedMotion: false });
    await handle.ready;
    expect(renderer.setSize).not.toHaveBeenCalled();
  });
});

describe('when things go wrong', () => {
  it('says so if the data cannot be fetched, and the retry button works', async () => {
    let calls = 0;
    const { root, handle, renderers } = setup({
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) throw new TypeError('offline');
        return okResponse();
      },
    });
    await handle.ready;
    expect(text(root, '.status')).toContain('could not be loaded');
    expect(renderers).toHaveLength(0);
    root.querySelector<HTMLButtonElement>('.retry')!.click();
    expect(text(root, '.status')).toBe('Loading the Earth…');
    await vi.waitFor(() => expect(root.querySelector('.panel')).not.toBeNull());
    expect(root.querySelector('.status')).toBeNull();
    expect(renderers).toHaveLength(1);
  });

  it('treats an HTTP error and a damaged file the same way', async () => {
    const http = setup({ fetchImpl: async () => ({ ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) }) });
    await http.handle.ready;
    expect(text(http.root, '.status')).toContain('could not be loaded');
    const damaged = setup({ fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(30) }) });
    await damaged.handle.ready;
    expect(damaged.root.querySelector('.status')?.classList.contains('error')).toBe(true);
  });

  it('explains when 3D graphics are not available, and a retry can recover', async () => {
    let attempts = 0;
    const renderer = stubRenderer();
    const { root, handle } = setup({
      rendererFactory: () => {
        attempts += 1;
        if (attempts === 1) throw new Error('no webgl');
        return renderer;
      },
    });
    await handle.ready;
    expect(text(root, '.status')).toContain('3D graphics');
    expect(root.querySelector('.panel')).toBeNull();
    root.querySelector<HTMLButtonElement>('.retry')!.click();
    await vi.waitFor(() => expect(root.querySelector('.panel')).not.toBeNull());
  });

  it('really has no 3D graphics in the test browser, and says so', async () => {
    const root = makeRoot();
    const handle = mount(root, { dataUrl: '/d', fetchImpl: async () => okResponse(), scheduler: new FakeScheduler(), reducedMotion: false });
    await handle.ready;
    expect(text(root, '.status')).toContain('3D graphics');
  });

  it('does not show an error just because it was closed while loading', async () => {
    const gate = deferred<ReturnType<typeof okResponse>>();
    const { root, handle, renderers } = setup({ fetchImpl: () => gate.promise });
    handle.dispose();
    gate.resolve(okResponse());
    await handle.ready;
    expect(renderers).toHaveLength(0);
    expect(root.children).toHaveLength(0);
  });

  it('shows no error when the load is aborted by dispose, and ignores a late failure', async () => {
    const gate = deferred<never>();
    const { root, handle } = setup({ fetchImpl: () => gate.promise });
    handle.dispose();
    gate.resolve(undefined as never);
    await handle.ready;
    expect(root.querySelector('.status')).toBeNull();
  });
});

describe('cleanup', () => {
  it('stops everything, empties the page and frees the graphics on dispose', async () => {
    const { root, scheduler, renderers, handle } = setup();
    await handle.ready;
    scheduler.step(0);
    const pendingFrame = [...scheduler.pending.values()][0]!;
    handle.dispose();
    expect(handle.diagnostics()).toMatchObject({ disposed: true, running: false });
    expect(scheduler.pending.size).toBe(0);
    expect(root.children).toHaveLength(0);
    expect(root.classList.contains('drift')).toBe(false);
    expect(root.dataset['state']).toBeUndefined();
    expect(renderers[0]!.dispose).toHaveBeenCalledOnce();
    expect(renderers[0]!.forceContextLoss).toHaveBeenCalledOnce();
    // A frame that was already queued when we closed must do nothing at all.
    const requested = scheduler.requested;
    const rendered = renderers[0]!.render.mock.calls.length;
    pendingFrame(5000);
    expect(scheduler.requested).toBe(requested);
    expect(renderers[0]!.render.mock.calls.length).toBe(rendered);
    handle.dispose();
    expect(renderers[0]!.dispose).toHaveBeenCalledOnce();
  });

  it('leaves no listener behind on the page after dispose', async () => {
    const tracker = trackListeners();
    try {
      const { handle, root } = setup();
      await handle.ready;
      const canvas = root.querySelector('canvas')!;
      handle.dispose();
      expect(tracker.leaked()).toEqual([]);
      expect(tracker.leakedOnConnected()).toEqual([]);
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 10 }));
    } finally {
      tracker.restore();
    }
  });

  it('survives many mount and dispose cycles without accumulating anything', async () => {
    const tracker = trackListeners();
    try {
      const root = makeRoot();
      const scheduler = new FakeScheduler();
      let created = 0;
      let disposed = 0;
      for (let i = 0; i < 40; i++) {
        const handle = mount(root, {
          dataUrl: '/d',
          fetchImpl: async () => okResponse(),
          rendererFactory: () => {
            created += 1;
            const renderer = stubRenderer();
            renderer.dispose.mockImplementation(() => {
              disposed += 1;
            });
            return renderer;
          },
          scheduler,
          reducedMotion: false,
        });
        await handle.ready;
        scheduler.step(i * 16);
        if (i % 3 === 0) root.querySelector<HTMLButtonElement>('.play')!.click();
        handle.dispose();
        expect(scheduler.pending.size).toBe(0);
        expect(root.children).toHaveLength(0);
      }
      expect(created).toBe(40);
      expect(disposed).toBe(40);
      expect(tracker.leaked()).toEqual([]);
      expect(tracker.leakedOnConnected()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it('closing in the middle of mounting again cannot leave two copies running', async () => {
    const root = makeRoot();
    const scheduler = new FakeScheduler();
    const options: MountOptions = {
      dataUrl: '/d',
      fetchImpl: async () => okResponse(),
      rendererFactory: () => stubRenderer(),
      scheduler,
      reducedMotion: false,
    };
    const first = mount(root, options);
    first.dispose();
    const second = mount(root, options);
    await Promise.all([first.ready, second.ready]);
    expect(root.querySelectorAll('canvas')).toHaveLength(1);
    expect(scheduler.pending.size).toBe(1);
    second.dispose();
    expect(scheduler.pending.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Following land, and the view from space
// ---------------------------------------------------------------------------------------------

/**
 * Builds a map with `plates` plates, every one standing still except plate 0, which turns about the
 * x axis a little more at each step. A land triangle sits on plate 0 around (0.2, 0.2, 0.96) and
 * another on plate 1 around (0.2, -0.2, -0.96). Land is always there (valid for the whole map).
 */
function landMap(plates: number, steps: number, maxAge: number) {
  const quats = new Int16Array(steps * plates * 4);
  for (let t = 0; t < steps; t++) {
    for (let p = 0; p < plates; p++) {
      const angle = p === 0 ? (t * 5 * Math.PI) / 180 : 0;
      const at = (t * plates + p) * 4;
      quats[at] = Math.round(Math.sin(angle / 2) * 32767);
      quats[at + 3] = Math.round(Math.cos(angle / 2) * 32767);
    }
  }
  const meta = { ...goodMeta(), maxAge, timeCount: steps, plateCount: plates, plateIds: Array.from({ length: plates }, (_, i) => i + 1) };
  return encode(meta, {
    ...goodSections(),
    quats,
    landPos: new Int16Array([0, 0, 32767, 0, 19660, 26214, 19660, 0, 26214, 0, 0, -32767, 0, -19660, -26214, 19660, 0, -26214]),
    landPlate: new Uint16Array([0, 0, 0, 1, 1, 1]),
    landValid: new Uint16Array([maxAge, 0, maxAge, 0, maxAge, 0, maxAge, 0, maxAge, 0, maxAge, 0]),
    landIndex: new Uint32Array([0, 1, 2, 3, 4, 5]),
  });
}

/** A point inside the land triangle on plate 0, and one inside the triangle on plate 1. */
const ON_PLATE_0: [number, number, number] = [0.2 / Math.hypot(0.2, 0.2, 0.96), 0.2 / Math.hypot(0.2, 0.2, 0.96), 0.96 / Math.hypot(0.2, 0.2, 0.96)];
const ON_PLATE_1: [number, number, number] = [ON_PLATE_0[0], -ON_PLATE_0[1], -ON_PLATE_0[2]];
/** Where a point of plate 0 is `deg` degrees back in time in landMap(): that plate turns 5 degrees per step about the x axis. */
const turnedBack = (p: [number, number, number], deg: number): [number, number, number] => {
  const a = (deg * Math.PI) / 180;
  return [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)];
};
const OPEN_SEA: [number, number, number] = [0, 1, 0];

function setupApp(overrides: Partial<MountOptions> = {}, map: () => ArrayBuffer = fixtureBuffer) {
  const fetchImpl = vi.fn<FetchLike>(async () => ({ ok: true, status: 200, arrayBuffer: async () => map() }));
  const made = setup({ fetchImpl, ...overrides });
  let clock = 0;
  const advance = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      made.scheduler.step(clock);
      clock += 16;
    }
  };
  const q = <T extends Element>(selector: string) => made.root.querySelector(selector) as T;
  const canvas = () => q<HTMLCanvasElement>('canvas.globe');
  canvas().getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  /** A quick tap on the globe at a place on screen. */
  let time = 1000;
  const tap = (x = 400, y = 300) => {
    const down = new Event('pointerdown', { bubbles: true, cancelable: true });
    const up = new Event('pointerup', { bubbles: true, cancelable: true });
    for (const [event, t] of [[down, time], [up, time + 40]] as const) {
      Object.defineProperties(event, { pointerId: { value: 1 }, clientX: { value: x }, clientY: { value: y }, timeStamp: { value: t } });
    }
    canvas().dispatchEvent(down);
    canvas().dispatchEvent(up);
    time += 500;
  };
  /** How lit each of the two plates is, as the shader reads it (row 1 of the rotation texture). */
  const litPlates = () => {
    const scene = made.renderers[0]!.render.mock.calls[0]![0] as THREE.Scene;
    let data: Float32Array | undefined;
    scene.traverse((object) => {
      const uniforms = ((object as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
      const texture = uniforms?.['uQuats']?.value as THREE.DataTexture | undefined;
      if (texture) data = texture.image.data as unknown as Float32Array;
    });
    const plates = (data!.length / 8) | 0;
    return [data![plates * 4], data![plates * 4 + 4]];
  };
  /** Whether the pins of the followed land are showing. */
  const pinVisible = () => {
    const scene = made.renderers[0]!.render.mock.calls[0]![0] as THREE.Scene;
    let visible = false;
    scene.traverse((object) => {
      if ((object as THREE.Points).isPoints && (object as THREE.Points).renderOrder === 6) visible = object.visible;
    });
    return visible;
  };
  const earthGroup = () => {
    const scene = made.renderers[0]!.render.mock.calls[0]![0] as THREE.Scene;
    return scene.children[3]!;
  };
  const items = () => [...made.root.querySelectorAll('.follow-item')];
  return { ...made, fetchImpl, advance, q, tap, litPlates, pinVisible, earthGroup, items };
}

/** Make the next taps land on the given point of the globe, whatever is on screen. */
function tapsLandAt(...points: Array<[number, number, number] | null>) {
  const queue = [...points];
  return vi.spyOn(Globe.prototype, 'pointOnEarth').mockImplementation(() => queue.shift() ?? null);
}

describe('the follow panel', () => {
  it('sits first in the controls, with a hint to tap the globe', async () => {
    const t = setupApp();
    await t.handle.ready;
    const row = t.q<HTMLElement>('.panel-body').firstElementChild!;
    expect(row.classList.contains('follow-row')).toBe(true);
    expect(text(t.root, '.follow-hint')).toContain('Tap the land on the globe');
    expect(t.q<HTMLElement>('.follow-head').hidden).toBe(true);
    expect(t.pinVisible).toBeDefined();
  });

  it('the credits name the model and do not mention place names', async () => {
    const t = setupApp();
    await t.handle.ready;
    expect(text(t.root, '.credits')).toContain('Merdith');
    expect(text(t.root, '.credits')).not.toMatch(/place names|political/i);
  });

  it('has no list of places to fetch: only the map and the terrain are ever requested', async () => {
    const t = setupApp();
    await t.handle.ready;
    t.advance(5);
    expect(t.fetchImpl.mock.calls.map((c) => c[0])).toEqual(['/data.bin', `${import.meta.env.BASE_URL}data/relief.bin`]);
    expect(t.root.querySelector('input[type="text"]')).toBeNull();
  });
});

describe('tapping the globe to follow land', () => {
  it('follows the piece of land that was tapped: its plate glows, a pin appears, the panel lists it', async () => {
    const setTracked = vi.spyOn(Globe.prototype, 'setTracked');
    const t = setupApp({ reducedMotion: true });
    tapsLandAt(ON_PLATE_0);
    await t.handle.ready;
    t.advance(1);
    expect(t.pinVisible()).toBe(false);
    t.tap();
    expect(setTracked).toHaveBeenLastCalledWith([0]);
    t.advance(60);
    expect(t.litPlates()).toEqual([1, 0]);
    expect(t.pinVisible()).toBe(true);
    expect(text(t.root, '.follow-count')).toBe('Following 1 piece of land');
    expect(t.items()).toHaveLength(1);
    expect(text(t.root, '.follow-label')).toBe('Spot 1');
    expect(t.q<HTMLElement>('.follow-hint').hidden).toBe(true);
  });

  it('asks the globe about the tapped place on screen, in normalised coordinates', async () => {
    const spy = tapsLandAt(null);
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    t.tap(200, 150);
    expect(spy).toHaveBeenCalledWith(-0.5, 0.5);
    t.tap(800, 600);
    expect(spy).toHaveBeenLastCalledWith(1, -1);
  });

  it('tapping the same piece again lets it go', async () => {
    const t = setupApp({ reducedMotion: true });
    tapsLandAt(ON_PLATE_0, ON_PLATE_0);
    await t.handle.ready;
    t.advance(1);
    t.tap();
    t.advance(60);
    t.tap();
    t.advance(60);
    expect(t.items()).toHaveLength(0);
    expect(t.litPlates()).toEqual([0, 0]);
    expect(t.pinVisible()).toBe(false);
    expect(t.q<HTMLElement>('.follow-hint').hidden).toBe(false);
  });

  it('can follow many pieces at once, each with its own number', async () => {
    const t = setupApp({ reducedMotion: true }, () => landMap(2, 3, 10));
    tapsLandAt(ON_PLATE_0, ON_PLATE_1);
    await t.handle.ready;
    t.advance(1);
    t.tap();
    t.tap();
    t.advance(60);
    expect(text(t.root, '.follow-count')).toBe('Following 2 pieces of land');
    expect(t.items().map((i) => i.querySelector('.follow-label')!.textContent)).toEqual(['Spot 1', 'Spot 2']);
    expect(t.litPlates()).toEqual([1, 1]);
  });

  it('each spot has its own button to let it go, and Clear all lets everything go', async () => {
    const t = setupApp({ reducedMotion: true }, () => landMap(2, 3, 10));
    tapsLandAt(ON_PLATE_0, ON_PLATE_1);
    await t.handle.ready;
    t.advance(1);
    t.tap();
    t.tap();
    t.advance(60);
    t.q<HTMLButtonElement>('.follow-remove[aria-label="Stop following Spot 1"]').click();
    t.advance(60);
    expect(t.items()).toHaveLength(1);
    expect(t.litPlates()).toEqual([0, 1]);
    expect(text(t.root, '.follow-label')).toBe('Spot 2');
    t.q<HTMLButtonElement>('.follow-clear').click();
    t.advance(60);
    expect(t.items()).toHaveLength(0);
    expect(t.litPlates()).toEqual([0, 0]);
    expect(t.pinVisible()).toBe(false);
  });

  it('does nothing when the tap is not on the globe, or on open sea', async () => {
    const setTracked = vi.spyOn(Globe.prototype, 'setTracked');
    const t = setupApp({ reducedMotion: true });
    tapsLandAt(null, OPEN_SEA);
    await t.handle.ready;
    t.advance(1);
    setTracked.mockClear();
    t.tap(); // off the globe
    t.tap(); // on the globe, over sea
    expect(setTracked).not.toHaveBeenCalled();
    expect(t.items()).toHaveLength(0);
    expect(t.pinVisible()).toBe(false);
  });

  it('ignores a tap while the canvas has no size', async () => {
    const spy = tapsLandAt(ON_PLATE_0);
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    t.q<HTMLCanvasElement>('canvas.globe').getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    t.tap();
    expect(spy).not.toHaveBeenCalled();
    expect(t.items()).toHaveLength(0);
  });

  it('picks the land as it is at the age on screen', async () => {
    const pick = vi.spyOn(LandPicker.prototype, 'pick');
    const t = setupApp({ reducedMotion: true, autoplay: false });
    tapsLandAt(ON_PLATE_0);
    await t.handle.ready;
    t.advance(1);
    pick.mockClear(); // finding where the volcanic provinces sit also picks, once for each, at age 0
    t.tap();
    expect(pick).toHaveBeenCalledOnce();
    expect(pick.mock.calls[0]![1]).toBe(10); // the tiny map starts at its only age: 10 million years ago
    expect(pick.mock.calls[0]![0]).toEqual(ON_PLATE_0);
  });

  it('stops following more once it holds as many as it can', async () => {
    let plate = 0;
    vi.spyOn(LandPicker.prototype, 'pick').mockImplementation(() => ({ plate: plate++, x: 0, y: 0, z: 1 }));
    const t = setupApp({ reducedMotion: true }, () => landMap(MAX_PINS + 4, 3, 10));

    tapsLandAt(...Array.from({ length: MAX_PINS + 3 }, () => ON_PLATE_0));
    await t.handle.ready;
    t.advance(1);
    for (let i = 0; i < MAX_PINS + 3; i++) t.tap();
    t.advance(2);
    expect(t.items()).toHaveLength(MAX_PINS);
    expect(text(t.root, '.follow-count')).toBe(`Following ${MAX_PINS} pieces of land`);
  });

  it('does not pick in the wide view, where Earth is too small to tap', async () => {
    const real = Globe.prototype.pointOnEarth;
    // Land is "under" every tap that Earth would accept at all: the globe itself decides when that is.
    vi.spyOn(Globe.prototype, 'pointOnEarth').mockImplementation(function (this: Globe, x: number, y: number) {
      return real.call(this, x, y) ? ON_PLATE_0 : null;
    });
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    t.q<HTMLButtonElement>('.space-toggle').click();
    t.advance(220);
    expect(t.root.dataset['view']).toBe('space');
    for (const [x, y] of [[400, 300], [350, 250], [450, 350], [400, 400]] as const) t.tap(x, y);
    t.advance(2);
    expect(t.items()).toHaveLength(0);
    // back on Earth the same taps do follow land
    t.q<HTMLButtonElement>('.space-toggle').click();
    t.advance(220);
    expect(t.root.dataset['view']).toBe('earth');
    t.tap(400, 270);
    t.advance(2);
    expect(t.items()).toHaveLength(1);
  });

  it('keeps following the land while out in space', async () => {
    const t = setupApp({ reducedMotion: true });
    tapsLandAt(ON_PLATE_0);
    await t.handle.ready;
    t.advance(1);
    t.tap();
    t.q<HTMLButtonElement>('.space-toggle').click();
    t.advance(220);
    expect(t.items()).toHaveLength(1);
    expect(t.pinVisible()).toBe(true);
    expect(t.litPlates()).toEqual([1, 0]);
  });
});

describe('the words about followed land', () => {
  const longMap = () => landMap(2, 11, 50);

  it('says where each spot was and keeps that up to date as time moves, ending with today', async () => {
    const t = setupApp({ autoplay: false, reducedMotion: true }, longMap);
    tapsLandAt(turnedBack(ON_PLATE_0, 40));
    await t.handle.ready;
    t.advance(1);
    const slider = t.q<HTMLInputElement>('.slider');
    slider.value = '40';
    slider.dispatchEvent(new Event('input'));
    t.advance(2);
    t.tap();
    t.advance(2);
    const early = text(t.root, '.follow-where');
    expect(early).toMatch(/equator|Pole/);
    expect(text(t.root, '.follow-moved')).toContain('from where it is today');
    t.q<HTMLButtonElement>('.play').click();
    t.advance(1500); // the whole trip, to today
    expect(text(t.root, '.age')).toBe('Today');
    expect(text(t.root, '.follow-where')).toBe('Where it is today');
    expect(t.root.querySelector('.follow-moved')).toBeNull();
    expect(early).not.toBe('Where it is today');
  });

  it('the pin moves with its plate: the words change while the land turns', async () => {
    const t = setupApp({ autoplay: false, reducedMotion: true }, longMap);
    tapsLandAt(turnedBack(ON_PLATE_0, 40));
    await t.handle.ready;
    t.advance(1);
    const slider = t.q<HTMLInputElement>('.slider');
    slider.value = '40';
    slider.dispatchEvent(new Event('input'));
    t.advance(2);
    t.tap();
    t.advance(2);
    const seen = new Set<string | null>();
    t.q<HTMLButtonElement>('.play').click();
    for (let i = 0; i < 40; i++) {
      t.advance(10);
      seen.add(text(t.root, '.follow-where'));
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it('swings the view when the start moves, and keeps following while playing', async () => {
    const t = setupApp({ autoplay: false, reducedMotion: false }, longMap);
    tapsLandAt(turnedBack(ON_PLATE_0, 40));
    await t.handle.ready;
    t.advance(1);
    const slider = t.q<HTMLInputElement>('.slider');
    slider.value = '40';
    slider.dispatchEvent(new Event('input'));
    t.advance(5);
    expect(text(t.root, '.age')).toBe('40 million years ago');
    t.tap();
    t.q<HTMLButtonElement>('.play').click(); // playing while following uses the follow rate
    t.advance(120);
    expect(text(t.root, '.follow-label')).toBe('Spot 1');
    expect(text(t.root, '.age')).not.toBe('40 million years ago');
  });
});

describe('closing while following', () => {
  it('leaves nothing behind on the page', async () => {
    const tracker = trackListeners();
    try {
      const t = setupApp({ autoplay: false, reducedMotion: true }, () => landMap(2, 11, 50));
      tapsLandAt(turnedBack(ON_PLATE_0, 40));
      await t.handle.ready;
      t.advance(1);
      const slider = t.q<HTMLInputElement>('.slider');
      slider.value = '40';
      slider.dispatchEvent(new Event('input'));
      t.advance(2);
      t.tap();
      t.advance(2);
      expect(t.items()).toHaveLength(1);
      t.handle.dispose();
      expect(t.root.children).toHaveLength(0);
      expect(tracker.leaked()).toEqual([]);
      expect(tracker.leakedOnConnected()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it('a tap after closing does nothing', async () => {
    const t = setupApp({ reducedMotion: true });
    const spy = tapsLandAt(turnedBack(ON_PLATE_0, 40));
    await t.handle.ready;
    t.advance(1);
    const canvas = t.q<HTMLCanvasElement>('canvas.globe');
    t.handle.dispose();
    spy.mockClear();
    canvas.dispatchEvent(new Event('pointerdown'));
    canvas.dispatchEvent(new Event('pointerup'));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('the view from space', () => {
  it('opens in the wide view and glides in to Earth', async () => {
    const t = setupApp();
    await t.handle.ready;
    t.advance(1);
    expect(t.root.dataset['view']).toBe('space');
    expect(t.earthGroup().scale.x).toBeCloseTo(1.8, 6);
    t.advance(60);
    expect(t.root.dataset['view']).toBe('moving');
    expect(t.earthGroup().scale.x).toBeGreaterThan(1);
    expect(t.earthGroup().scale.x).toBeLessThan(1.8);
    t.advance(200);
    expect(t.root.dataset['view']).toBe('earth');
    expect(t.earthGroup().scale.x).toBe(1);
  });

  it('starts close to Earth when motion is reduced', async () => {
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    expect(t.root.dataset['view']).toBe('earth');
    expect(t.earthGroup().scale.x).toBe(1);
  });

  it('the Zoom out button flies out to the solar system, and back', async () => {
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    const button = t.q<HTMLButtonElement>('.space-toggle');
    const ghost = t.q<HTMLButtonElement>('.ghost-toggle:not(.space-toggle)');
    expect(button.textContent).toBe('Zoom out');
    button.click();
    expect(button.textContent).toBe('Back to Earth');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(t.root.classList.contains('in-space')).toBe(true);
    expect(ghost.hidden).toBe(true);
    t.advance(2);
    expect(t.root.dataset['view']).toBe('moving');
    t.advance(200);
    expect(t.root.dataset['view']).toBe('space');
    button.click();
    expect(button.textContent).toBe('Zoom out');
    expect(ghost.hidden).toBe(false);
    expect(t.root.classList.contains('in-space')).toBe(false);
    t.advance(2);
    expect(t.root.dataset['view']).toBe('moving');
    t.advance(200);
    expect(t.root.dataset['view']).toBe('earth');
  });

  it('keeps zooming out past the end and the view leaves Earth; zooming in past the end of that comes back', async () => {
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    const canvas = t.q<HTMLCanvasElement>('canvas.globe');
    const button = t.q<HTMLButtonElement>('.space-toggle');
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 1000, cancelable: true }));
    expect(button.textContent).toBe('Back to Earth');
    t.advance(220);
    expect(t.root.dataset['view']).toBe('space');
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -1500, cancelable: true }));
    expect(button.textContent).toBe('Zoom out');
    t.advance(220);
    expect(t.root.dataset['view']).toBe('earth');
  });

  it('many small wheel steps add up to leaving Earth, but only once the end of the range is reached', async () => {
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    const canvas = t.q<HTMLCanvasElement>('canvas.globe');
    const button = t.q<HTMLButtonElement>('.space-toggle');
    for (let i = 0; i < 3; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    expect(button.textContent).toBe('Zoom out'); // still on the way to the widest close view
    for (let i = 0; i < 12; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    expect(button.textContent).toBe('Back to Earth');
  });

  it('a small nudge on the wheel does not leave Earth', async () => {
    const t = setupApp({ reducedMotion: true });
    await t.handle.ready;
    t.advance(1);
    t.q<HTMLCanvasElement>('canvas.globe').dispatchEvent(new WheelEvent('wheel', { deltaY: 30, cancelable: true }));
    expect(t.q<HTMLButtonElement>('.space-toggle').textContent).toBe('Zoom out');
  });

  it('forgets which view it was in when it is closed', async () => {
    const t = setupApp();
    await t.handle.ready;
    t.advance(1);
    expect(t.root.dataset['view']).toBe('space');
    t.handle.dispose();
    expect(t.root.dataset['view']).toBeUndefined();
    expect(t.root.classList.contains('in-space')).toBe(false);
  });
});
