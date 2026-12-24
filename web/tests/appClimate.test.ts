import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type MountOptions } from '../src/app';
import { GLACIAL_DEPOSITS } from '../src/content/climate';
import type { FetchLike } from '../src/data/loader';
import { SpotTracker } from '../src/core/spots';
import { Orbit } from '../src/core/orbit';
import { Globe } from '../src/render/globe';
import { FakeScheduler, fixtureBuffer, fixtureData, reliefBuffer, stubRenderer } from './helpers';

const reliefFile = () => reliefBuffer(4, 2, 6500, [0, 10, 20, 30, 40, 50, 60, 70]);
const response = (buffer: () => ArrayBuffer) => ({ ok: true, status: 200, arrayBuffer: async () => buffer() });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

function makeRoot(): HTMLElement {
  const root = document.createElement('div');
  Object.defineProperty(root, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(root, 'clientHeight', { value: 600, configurable: true });
  document.body.append(root);
  return root;
}

function setup(fetchImpl: FetchLike, overrides: Partial<MountOptions> = {}) {
  const root = makeRoot();
  const scheduler = new FakeScheduler();
  const handle = mount(root, {
    dataUrl: '/data.bin',
    reliefUrl: '/relief.bin',
    fetchImpl,
    rendererFactory: () => stubRenderer(),
    scheduler,
    reducedMotion: true,
    autoplay: false,
    ...overrides,
  });
  let clock = 0;
  const advance = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      scheduler.step(clock);
      clock += 16;
    }
  };
  return { root, handle, advance };
}

/** Serves the map and the terrain by their addresses. */
const server = (relief: (() => Promise<ReturnType<typeof response>>) | null = async () => response(reliefFile)): FetchLike =>
  vi.fn<FetchLike>(async (url) => (url === '/relief.bin' ? (relief ? relief() : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }) : response(fixtureBuffer)));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('the terrain file', () => {
  it('is handed to the globe once it arrives', async () => {
    const setRelief = vi.spyOn(Globe.prototype, 'setRelief');
    const { handle } = setup(server());
    await handle.ready;
    await vi.waitFor(() => expect(setRelief).toHaveBeenCalledOnce());
    expect(setRelief.mock.calls[0]![0]).toMatchObject({ width: 4, height: 2, maxHeightM: 6500 });
  });

  it('is used when it arrives before the map does', async () => {
    const setRelief = vi.spyOn(Globe.prototype, 'setRelief');
    const gate = deferred<ReturnType<typeof response>>();
    const fetchImpl = vi.fn<FetchLike>(async (url) => (url === '/relief.bin' ? response(reliefFile) : gate.promise));
    const { handle, root } = setup(fetchImpl);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    await Promise.resolve();
    expect(setRelief).not.toHaveBeenCalled();
    gate.resolve(response(fixtureBuffer));
    await handle.ready;
    expect(root.querySelector('.panel')).not.toBeNull();
    expect(setRelief).toHaveBeenCalledOnce();
  });

  it.each([
    ['cannot be found', () => server(null)],
    ['is damaged', () => server(async () => response(fixtureBuffer))],
    ['cannot be fetched at all', () => server(async () => Promise.reject(new TypeError('offline')))],
  ])('leaves the land flat, and nothing else changes, when it %s', async (_name, make) => {
    const setRelief = vi.spyOn(Globe.prototype, 'setRelief');
    const { handle, root } = setup(make());
    await handle.ready;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(setRelief).not.toHaveBeenCalled();
    expect(root.querySelector('.panel')).not.toBeNull();
    expect(root.querySelector('.status')).toBeNull();
  });

  it('is never used if the app is gone before it arrives', async () => {
    const setRelief = vi.spyOn(Globe.prototype, 'setRelief');
    const gate = deferred<ReturnType<typeof response>>();
    const { handle } = setup(server(() => gate.promise));
    await handle.ready;
    handle.dispose();
    gate.resolve(response(reliefFile));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(setRelief).not.toHaveBeenCalled();
  });

  it('is looked for next to the map by default', async () => {
    const fetchImpl = server();
    const { handle } = setup(fetchImpl, { reliefUrl: undefined as unknown as string });
    await handle.ready;
    expect((fetchImpl as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toContain(`${import.meta.env.BASE_URL}data/relief.bin`);
  });
});

describe('trying again after the map failed to load', () => {
  it('still gives the globe its terrain, and does not leave an old request running', async () => {
    const setRelief = vi.spyOn(Globe.prototype, 'setRelief');
    let maps = 0;
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      if (url === '/relief.bin') return response(reliefFile);
      maps += 1;
      if (maps === 1) throw new TypeError('offline');
      return response(fixtureBuffer);
    });
    const { handle, root } = setup(fetchImpl);
    await handle.ready;
    expect(root.querySelector('.retry')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.retry')!.click();
    await vi.waitFor(() => expect(root.querySelector('.panel')).not.toBeNull());
    await vi.waitFor(() => expect(setRelief).toHaveBeenCalled());
    expect(setRelief.mock.calls.length).toBe(1);
    // The terrain was fetched once, not again on the retry.
    expect(fetchImpl.mock.calls.filter((c) => c[0] === '/relief.bin')).toHaveLength(1);
    handle.dispose();
  });
});

describe('ice, lava and the layer switches', () => {
  it('give the globe the ice lines and the glow of the age on screen, every frame', async () => {
    const setClimate = vi.spyOn(Globe.prototype, 'setClimate');
    const { handle, advance } = setup(server());
    await handle.ready;
    advance(3);
    expect(setClimate).toHaveBeenCalled();
    const [ice, sites, levels, glacialSites, glacial] = setClimate.mock.calls[setClimate.mock.calls.length - 1]!;
    expect(ice).toMatchObject({ north: expect.any(Number), south: expect.any(Number), icehouse: expect.any(Number) });
    expect(Array.isArray(sites)).toBe(true);
    expect((levels as ArrayLike<number>).length).toBeGreaterThan(0);
    expect(Array.isArray(glacialSites)).toBe(true);
    expect((glacial as ArrayLike<number>).length).toBe(GLACIAL_DEPOSITS.length);
  });

  it('look for the places of ice evidence on the land that is there today, as they do for lava', async () => {
    const climate = await import('../src/core/climate');
    const resolve = vi.spyOn(climate, 'resolveSites');
    const { handle } = setup(server());
    await handle.ready;
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve.mock.calls[1]![1]).toBe(GLACIAL_DEPOSITS);
  });

  it('pass the switches on to the globe', async () => {
    const setLayers = vi.spyOn(Globe.prototype, 'setLayers');
    const { handle, root } = setup(server());
    await handle.ready;
    root.querySelector<HTMLButtonElement>('[data-layer="relief"]')!.click();
    expect(setLayers).toHaveBeenLastCalledWith({ relief: false, climate: true });
    root.querySelector<HTMLButtonElement>('[data-layer="climate"]')!.click();
    expect(setLayers).toHaveBeenLastCalledWith({ relief: false, climate: false });
  });
});

describe('the view while a province erupts', () => {
  it('turns to the province, and to the land again when it is over', async () => {
    const climate = await import('../src/core/climate');
    const site = { x: 0.6, y: 0.0, z: 0.8, plate: 0, radius: 5, cosRadius: 0.99, eruption: 0 };
    vi.spyOn(Globe.prototype, 'setClimate').mockImplementation(() => {});
    const resolve = vi.spyOn(climate, 'resolveSites');
    resolve.mockReturnValue([site]);
    const levels = vi.spyOn(climate, 'eruptionLevels');
    levels.mockReturnValue(Float32Array.of(1));
    const focus = vi.spyOn(Orbit.prototype, 'setFocus');
    const { handle, advance } = setup(server());
    await handle.ready;
    advance(2);
    const expected = new SpotTracker(fixtureData()).vectorAt(site, 10);
    const last = focus.mock.calls[focus.mock.calls.length - 1]![0]!;
    expect(last.lon).toBeCloseTo(Math.atan2(expected[0], expected[2]), 6);
    expect(last.lat).toBeCloseTo(Math.asin(expected[1]), 6);

    levels.mockReturnValue(Float32Array.of(0));
    advance(2);
    const after = focus.mock.calls[focus.mock.calls.length - 1]![0]!;
    expect(after.lon === last.lon && after.lat === last.lat).toBe(false);
  });
});
