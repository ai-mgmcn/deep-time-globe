import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Orbit } from '../../src/core/orbit';
import { Globe, createWebGLRenderer } from '../../src/render/globe';
import { fixtureData, stubRenderer } from '../helpers';

afterEach(() => vi.restoreAllMocks());

function make() {
  const canvas = document.createElement('canvas');
  const renderer = stubRenderer();
  const globe = new Globe(canvas, fixtureData(), () => renderer);
  return { canvas, renderer, globe };
}

describe('Globe', () => {
  it('builds a scene and renders it from the orbit', () => {
    const { renderer, globe } = make();
    const orbit = new Orbit(0, 0);
    orbit.setAspect(1);
    globe.resize(800, 600, 1);
    globe.render(orbit);
    expect(renderer.render).toHaveBeenCalledOnce();
    const [scene, camera] = renderer.render.mock.calls[0] as [THREE.Scene, THREE.PerspectiveCamera];
    // stars, the Milky Way, the Sun and planets, and Earth
    expect(scene.children).toHaveLength(4);
    const earth = scene.children[3]!;
    // ocean, atmosphere, the place pin, land, outline, today's outline
    expect(earth.children).toHaveLength(6);
    expect(camera.position.z).toBeCloseTo(orbit.distance, 5);
    expect(camera.aspect).toBeCloseTo(800 / 600);
  });

  it('turns the plates when the age changes', () => {
    const { globe } = make();
    const quatTexture = (globe as unknown as { quatTexture: THREE.DataTexture }).quatTexture;
    const versionBefore = quatTexture.version;
    globe.setAge(5);
    expect(quatTexture.version).toBeGreaterThan(versionBefore);
    const data = quatTexture.image.data as unknown as Float32Array;
    expect(data[5]).toBeCloseTo(Math.sin((10 * Math.PI) / 180), 4);
    const uniforms = (globe as unknown as { landUniforms: Record<string, THREE.IUniform> }).landUniforms;
    expect(uniforms['uAge']!.value).toBe(5);
  });

  it('clamps and ignores bad sizes', () => {
    const { renderer, globe } = make();
    globe.resize(0, 100, 2);
    globe.resize(100, 0, 2);
    globe.resize(Number.NaN, 100, 2);
    expect(renderer.setSize).not.toHaveBeenCalled();
    globe.resize(640, 480, 5);
    expect(renderer.setPixelRatio).toHaveBeenCalledWith(2);
    globe.resize(640, 480, 0.5);
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(1);
    expect(renderer.setSize).toHaveBeenCalledWith(640, 480, false);
  });

  it('shows and hides the outline of today', () => {
    const { globe } = make();
    const ghost = (globe as unknown as { ghost: THREE.LineSegments }).ghost;
    expect(ghost.visible).toBe(false);
    globe.setGhostVisible(true);
    expect(ghost.visible).toBe(true);
  });

  it('stops drawing while the graphics context is lost and carries on when it returns', () => {
    const { canvas, renderer, globe } = make();
    const orbit = new Orbit();
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    globe.render(orbit);
    expect(renderer.render).not.toHaveBeenCalled();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    globe.render(orbit);
    expect(renderer.render).toHaveBeenCalledOnce();
  });

  it('reports what is on the GPU', () => {
    expect(make().globe.gpuStats()).toEqual({ geometries: 5, textures: 1 });
  });

  it('copes with data that has no plates', () => {
    const data = fixtureData();
    data.plateCount = 0;
    data.plateIds = [];
    data.quats = new Float32Array(0);
    data.land = { positions: new Float32Array(0), plate: new Uint16Array(0), valid: new Uint16Array(0), index: new Uint32Array(0) };
    data.lines = { ...data.land };
    const globe = new Globe(document.createElement('canvas'), data, () => stubRenderer());
    expect(() => globe.setAge(3)).not.toThrow();
  });
});

describe('Globe cleanup', () => {
  it('releases every GPU object it created, exactly once', () => {
    const geometry = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const material = vi.spyOn(THREE.Material.prototype, 'dispose');
    const texture = vi.spyOn(THREE.Texture.prototype, 'dispose');
    const { renderer, globe } = make();
    globe.dispose();
    globe.dispose();
    expect(geometry).toHaveBeenCalledTimes(12); // stars, Sun, glow, path, planet ball, ring disc, Milky Way, ocean, atmosphere, pin, land, lines
    expect(material).toHaveBeenCalledTimes(19);
    expect(texture).toHaveBeenCalledTimes(2); // the rotations, and the blank terrain
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(renderer.forceContextLoss).toHaveBeenCalledOnce();
  });

  it('empties the scene and removes its canvas listeners', () => {
    const { canvas, renderer, globe } = make();
    const scene = (globe as unknown as { scene: THREE.Scene }).scene;
    const remove = vi.spyOn(canvas, 'removeEventListener');
    globe.dispose();
    expect(scene.children).toHaveLength(0);
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(['webglcontextlost', 'webglcontextrestored']);
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(false);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });

  it('does nothing after dispose', () => {
    const { renderer, globe } = make();
    globe.dispose();
    globe.setAge(5);
    globe.resize(100, 100, 1);
    globe.render(new Orbit());
    expect(renderer.render).not.toHaveBeenCalled();
    expect(renderer.setSize).not.toHaveBeenCalled();
  });

  it('works with a renderer that cannot force a context loss', () => {
    const renderer = stubRenderer();
    delete (renderer as { forceContextLoss?: unknown }).forceContextLoss;
    const globe = new Globe(document.createElement('canvas'), fixtureData(), () => renderer);
    expect(() => globe.dispose()).not.toThrow();
  });

  it('does not leak a half-built globe when construction fails', () => {
    const renderer = stubRenderer();
    const data = fixtureData();
    (data.land as { positions: unknown }).positions = [];
    const canvas = document.createElement('canvas');
    const remove = vi.spyOn(canvas, 'removeEventListener');
    expect(() => new Globe(canvas, data, () => renderer)).toThrow();
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe('createWebGLRenderer', () => {
  it('asks three.js for a renderer on the given canvas', () => {
    const canvas = document.createElement('canvas');
    // jsdom has no WebGL, so three.js reports that clearly instead of crashing silently.
    expect(() => createWebGLRenderer(canvas)).toThrow();
  });
});

type Internals = {
  quatData: Float32Array;
  quatTexture: THREE.DataTexture;
  earth: THREE.Group;
  camera: THREE.PerspectiveCamera;
  lightUniform: THREE.IUniform<THREE.Vector3>;
  stars: THREE.Points;
  space: { backdrop: THREE.Mesh; bodies: THREE.Group };
  landUniforms: Record<string, THREE.IUniform>;
  outlineUniforms: Record<string, THREE.IUniform>;
  spaceAmount: number;
};
const inside = (globe: Globe) => globe as unknown as Internals;
const pinOf = (globe: Globe) => inside(globe).earth.children.find((c) => c.type === 'Points') as THREE.Points;

function orbits() {
  const close = new Orbit(30, 20);
  close.setAspect(1);
  const wide = new Orbit(35, 32);
  wide.setFit(88);
  return { close, wide };
}

describe('following land', () => {
  /** How lit each plate is, as the shader reads it: the red channel of row 1 of the rotation texture. */
  const lit = (globe: Globe) => {
    const g = inside(globe);
    return [g.quatData[2 * 4], g.quatData[2 * 4 + 4]];
  };

  it('writes how lit each plate is into the second row of the rotation texture as time passes', () => {
    const { globe } = make();
    const g = inside(globe);
    const version = g.quatTexture.version;
    globe.setTracked([1]);
    globe.tick(0.35);
    expect(lit(globe)[0]).toBe(0);
    expect(lit(globe)[1]).toBeCloseTo(0.5, 5);
    expect(g.quatTexture.version).toBeGreaterThan(version);
    // the rotation row is untouched
    expect(g.quatData[3]).toBe(1);
    globe.tick(2);
    expect(lit(globe)).toEqual([0, 1]);
    globe.setTracked([0, 1]);
    globe.tick(2);
    expect(lit(globe)).toEqual([1, 1]);
    globe.setTracked(null);
    globe.tick(2);
    expect(lit(globe)).toEqual([0, 0]);
  });

  it('keeps the lit plates when the rotations are updated for a new age', () => {
    const { globe } = make();
    globe.setTracked([1]);
    globe.tick(2);
    globe.setAge(5);
    expect(lit(globe)).toEqual([0, 1]);
  });

  it('dims the rest of the map while land is followed, and never fades the glow itself with a uniform', () => {
    const { globe } = make();
    const g = inside(globe);
    expect(g.landUniforms['uDim']!.value).toBe(0);
    expect(g.landUniforms['uAppear']!.value).toBe(1);
    globe.setTracked([0]);
    globe.tick(0.35);
    for (const uniforms of [g.landUniforms, g.outlineUniforms]) {
      expect(uniforms['uDim']!.value).toBeGreaterThan(0.5);
      expect(uniforms['uAppear']!.value).toBe(1);
    }
    globe.tick(3);
    expect(g.landUniforms['uDim']!.value).toBe(1);
    globe.setTracked(null);
    globe.tick(3);
    expect(g.landUniforms['uDim']!.value).toBe(0);
  });

  it('places a pin for every followed spot, and only while something is followed', () => {
    const { globe } = make();
    expect(pinOf(globe).visible).toBe(false);
    globe.setPins([[0, 1, 0]]);
    expect(pinOf(globe).visible).toBe(false);
    globe.setTracked([0, 1]);
    globe.setPins([[0, 1, 0], [1, 0, 0]]);
    expect(pinOf(globe).visible).toBe(true);
    expect(pinOf(globe).geometry.drawRange.count).toBe(2);
    expect(pinOf(globe).geometry.getAttribute('position').getY(0)).toBeCloseTo(1.013, 5);
    expect(pinOf(globe).geometry.getAttribute('position').getX(1)).toBeCloseTo(1.013, 5);
    globe.setPins([]);
    expect(pinOf(globe).visible).toBe(false);
  });

  it('draws the pins at the screen density it was resized for', () => {
    const { globe } = make();
    globe.resize(400, 300, 2);
    const size = (pinOf(globe).material as THREE.ShaderMaterial).uniforms['uSize']!.value as number;
    globe.resize(400, 300, 1);
    expect((pinOf(globe).material as THREE.ShaderMaterial).uniforms['uSize']!.value).toBe(size / 2);
  });

  it('ignores following, pins and time after it has been disposed', () => {
    const { globe } = make();
    const g = inside(globe);
    globe.dispose();
    globe.setTracked([1]);
    globe.setPins([[0, 1, 0]]);
    globe.tick(1);
    globe.setSpace(1, 2);
    expect(g.quatData[2 * 4 + 4]).toBe(0);
    expect(g.spaceAmount).toBe(0);
  });
});

describe('finding the point on Earth under the screen', () => {
  function ready(width = 800, height = 600) {
    const made = make();
    const { close } = orbits();
    made.globe.resize(width, height, 1);
    return { ...made, close };
  }
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  /** The first point on screen, scanning a grid, where Earth is hit. */
  const anyHit = (globe: Globe) => {
    for (let x = -0.9; x <= 0.91; x += 0.1) for (let y = -0.9; y <= 0.91; y += 0.1) {
      const point = globe.pointOnEarth(x, y);
      if (point) return Object.assign(point, { ndc: [x, y] as const });
    }
    return null;
  };

  it('finds the side of Earth that faces the camera in the middle of the view', () => {
    const { globe, close } = ready();
    globe.render(close);
    const point = globe.pointOnEarth(0, 0)!;
    expect(point).not.toBeNull();
    expect(Math.hypot(...point)).toBeCloseTo(1, 5);
    const camera = close.position().map((v) => v / close.distance);
    expect(dot(point, camera)).toBeGreaterThan(0.95);
  });

  it('moves along the surface as the point on screen moves', () => {
    const { globe, close } = ready();
    globe.render(close);
    const middle = globe.pointOnEarth(0, 0)!;
    const right = globe.pointOnEarth(0.3, 0)!;
    expect(right).not.toBeNull();
    expect(dot(right, middle)).toBeLessThan(0.999);
    // moving right on screen means moving east, which turns the point toward +x here
    expect(right[0]).toBeGreaterThan(middle[0]);
  });

  it('finds nothing where the ray misses Earth', () => {
    const { globe, close } = ready();
    globe.render(close);
    expect(globe.pointOnEarth(1, 1)).toBeNull();
    expect(globe.pointOnEarth(-1, -1)).toBeNull();
  });

  it('undoes Earth being moved and enlarged on its circle round the Sun', () => {
    const { globe, close } = ready();
    const { wide } = orbits();
    globe.setSpace(0.4, 1.3);
    globe.render(close, wide);
    const point = anyHit(globe)!;
    expect(point).not.toBeNull();
    expect(Math.hypot(point[0], point[1], point[2])).toBeCloseTo(1, 5);
    // Putting the point back where Earth really is must land on the screen position that was asked about.
    const g = inside(globe);
    const scale = g.earth.scale.x;
    expect(scale).toBeCloseTo(1.32, 5);
    const world = new THREE.Vector3(...point).multiplyScalar(scale * 1.004).add(g.earth.position);
    const ndc = world.project(g.camera);
    expect(ndc.x).toBeCloseTo(point.ndc[0], 4);
    expect(ndc.y).toBeCloseTo(point.ndc[1], 4);
  });

  it('does not pick once the view is mostly out in space', () => {
    const { globe, close } = ready();
    const { wide } = orbits();
    globe.setSpace(0.6, 0);
    globe.render(close, wide);
    expect(anyHit(globe)).toBeNull();
    globe.setSpace(0.5, 0);
    globe.render(close, wide);
    expect(anyHit(globe)).not.toBeNull();
  });

  it('finds nothing after dispose', () => {
    const { globe, close } = ready();
    globe.render(close);
    globe.dispose();
    expect(globe.pointOnEarth(0, 0)).toBeNull();
  });
});

describe('the wide view', () => {
  it('keeps Earth on its circle round the Sun and makes it bigger as the view widens', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    for (const [amount, angle] of [[0, 0.5], [0.5, 2], [1, 4.4]] as const) {
      globe.setSpace(amount, angle);
      globe.render(close, wide);
      expect(g.earth.position.x).toBeCloseTo(Math.cos(angle) * 14.5, 5);
      expect(g.earth.position.z).toBeCloseTo(Math.sin(angle) * 14.5, 5);
      expect(g.earth.position.y).toBe(0);
      expect(g.earth.scale.x).toBeCloseTo(1 + 0.8 * amount, 6);
    }
  });

  it('keeps the amount between 0 and 1', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    globe.setSpace(5, 0);
    expect(g.spaceAmount).toBe(1);
    globe.render(close, wide);
    expect(g.earth.scale.x).toBeCloseTo(1.8, 6);
    globe.setSpace(-2, 0);
    expect(g.spaceAmount).toBe(0);
    expect(g.space.bodies.visible).toBe(false);
  });

  it('shows the Sun and planets only once the view has started to widen', () => {
    const { globe } = make();
    const g = inside(globe);
    globe.setSpace(0.4, 0);
    expect(g.space.bodies.visible).toBe(true);
    globe.setSpace(0, 0);
    expect(g.space.bodies.visible).toBe(false);
  });

  it('turns the planets as the angle changes', () => {
    const { globe } = make();
    const mercury = () => inside(globe).space.bodies.children.find((c) => c.type === 'Group')!.position.clone();
    globe.setSpace(1, 0);
    const before = mercury();
    globe.setSpace(1, 1);
    expect(mercury().distanceTo(before)).toBeGreaterThan(1);
  });

  it('looks at Earth from its usual distance when close', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    globe.setSpace(0, 1.2);
    globe.render(close, wide);
    expect(g.camera.position.distanceTo(g.earth.position)).toBeCloseTo(close.distance, 4);
  });

  it('looks at the whole system from the wide orbit when far', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    globe.setSpace(1, 1.2);
    globe.render(close, wide);
    const [x, y, z] = wide.position();
    expect(g.camera.position.toArray()).toEqual([expect.closeTo(x, 4), expect.closeTo(y, 4), expect.closeTo(z, 4)]);
    const direction = g.camera.getWorldDirection(new THREE.Vector3());
    expect(direction.dot(g.camera.position.clone().negate().normalize())).toBeCloseTo(1, 4);
  });

  it('glides between the two while the view is moving', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    globe.setSpace(0.5, 1.2);
    globe.render(close, wide);
    const earth = g.earth.position;
    const [cx, cy, cz] = close.position();
    const scale = 1.4;
    const nearCamera = new THREE.Vector3(cx * scale + earth.x, cy * scale + earth.y, cz * scale + earth.z);
    const [wx, wy, wz] = wide.position();
    const expected = nearCamera.clone().lerp(new THREE.Vector3(wx, wy, wz), 0.5);
    expect(g.camera.position.distanceTo(expected)).toBeLessThan(1e-4);
  });

  it('stays close if there is no wide orbit to go to', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close } = orbits();
    globe.setSpace(1, 0);
    globe.render(close);
    expect(g.camera.position.distanceTo(g.earth.position)).toBeCloseTo(close.distance * 1.8, 4);
  });

  it('is lit from the front close up and from the Sun in the wide view', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    globe.setSpace(0, 0.7);
    globe.render(close, wide);
    const steady = new THREE.Vector3(-0.45, 0.55, 0.75).normalize();
    expect(g.lightUniform.value.distanceTo(steady)).toBeLessThan(1e-6);
    globe.setSpace(1, 0.7);
    globe.render(close, wide);
    const toSun = g.earth.position.clone().negate().normalize().transformDirection(g.camera.matrixWorldInverse);
    expect(g.lightUniform.value.distanceTo(toSun)).toBeLessThan(1e-5);
    expect(g.lightUniform.value.length()).toBeCloseTo(1, 5);
  });

  it('keeps the stars and the Milky Way centred on the camera', () => {
    const { globe } = make();
    const g = inside(globe);
    const { close, wide } = orbits();
    for (const amount of [0, 1]) {
      globe.setSpace(amount, 0.3);
      globe.render(close, wide);
      expect(g.stars.position.distanceTo(g.camera.position)).toBe(0);
      expect(g.space.backdrop.position.distanceTo(g.camera.position)).toBe(0);
    }
  });
});

describe('Globe cleanup with followed land and the wide view', () => {
  it('frees exactly the same things as a plain globe', () => {
    const geometry = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const material = vi.spyOn(THREE.Material.prototype, 'dispose');
    const texture = vi.spyOn(THREE.Texture.prototype, 'dispose');
    const { renderer, globe } = make();
    const { close, wide } = orbits();
    globe.setTracked([0, 1]);
    globe.setPins([[0, 0, 1]]);
    globe.tick(1);
    globe.setSpace(0.7, 2);
    globe.render(close, wide);
    globe.dispose();
    globe.dispose();
    expect(geometry).toHaveBeenCalledTimes(12);
    expect(material).toHaveBeenCalledTimes(19);
    expect(texture).toHaveBeenCalledTimes(2); // the rotations, and the blank terrain
    expect(renderer.dispose).toHaveBeenCalledOnce();
    const scene = (globe as unknown as { scene: THREE.Scene }).scene;
    expect(scene.children).toHaveLength(0);
  });

  it('does not draw after being disposed in the wide view', () => {
    const { renderer, globe } = make();
    const { close, wide } = orbits();
    globe.setSpace(1, 0);
    globe.dispose();
    globe.render(close, wide);
    expect(renderer.render).not.toHaveBeenCalled();
  });
});
