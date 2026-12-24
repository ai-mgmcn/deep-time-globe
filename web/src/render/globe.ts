import * as THREE from 'three';
import type { DriftData, Layer } from '../data/format';
import type { Vec3 } from '../core/geo';
import { SelectionHighlight } from './selectionLayer';
import { ORBIT_RADIUS, SpaceScene } from './space';
import { FADE_WINDOW } from '../core/fade';
import type { Orbit } from '../core/orbit';
import { greenAt } from '../core/climate';
import { reliefLook } from '../core/relief';
import { sampleRotations } from '../core/rotation';
import type { Relief } from '../data/relief';
import { refineLayer } from '../data/refine';
import {
  ATMOSPHERE_FRAGMENT,
  LAND_FRAGMENT,
  MAX_SITES,
  OCEAN_FRAGMENT,
  OCEAN_VERTEX,
  OUTLINE_FRAGMENT,
  PLATE_VERTEX,
} from './shaders';

/** The slice of WebGLRenderer the globe uses, so tests can supply a stand-in. */
export interface RendererLike {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
  forceContextLoss?(): void;
  info: { memory: { geometries: number; textures: number } };
}

export type RendererFactory = (canvas: HTMLCanvasElement) => RendererLike;

export const createWebGLRenderer: RendererFactory = (canvas) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x03060d, 1);
  return renderer;
};

const MAX_PIXEL_RATIO = 2;
const DEG = Math.PI / 180;
/** The land mesh is cut into triangles no longer than this (radians) so that the ground can rise and fall. */
const REFINE_ANGLE = 1 * DEG;
/** How tall the highest ground may be on the unit globe. Real mountains would be a hair; this stretches them about 35 times. */
const RELIEF_HEIGHT = 0.036;

/** Where ice begins, in degrees of latitude from the equator (90 or more means no ice at all). */
function iceLine(degrees: number): number {
  return Math.min(Math.max(Number.isFinite(degrees) ? degrees : 90, 0), 90);
}

/** How cold the world is: the latitudes from which land and sea are frozen, in degrees (90 means never). */
export interface IceLook {
  north: number;
  south: number;
  seaNorth: number;
  seaSouth: number;
  /** 0 (warm world) to 1 (ice age). */
  icehouse: number;
}

/** A place that can erupt: where it is on today's map, which plate carries it, and how wide it is. */
export interface LavaSite {
  x: number;
  y: number;
  z: number;
  plate: number;
  cosRadius: number;
  /** Which eruption it belongs to: the index into the levels given to setClimate. */
  eruption: number;
}
const STAR_COUNT = 2600;
/** In the wide view Earth is drawn this much bigger, or it would be a speck. */
const EARTH_GROWTH = 0.8;

function plateGeometry(layer: Layer): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(layer.positions, 3));
  geometry.setAttribute('aPlate', new THREE.BufferAttribute(layer.plate, 1));
  geometry.setAttribute('aValid', new THREE.BufferAttribute(layer.valid, 2));
  geometry.setIndex(new THREE.BufferAttribute(layer.index, 1));
  return geometry;
}

/** Deterministic pseudo-random numbers, so the sky looks the same every visit. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function starField(): THREE.Points {
  const random = mulberry32(7);
  const positions = new Float32Array(STAR_COUNT * 3);
  // The Milky Way band (see GALAXY_FRAGMENT): half of the stars crowd toward it.
  const axis = new THREE.Vector3(0.78, 0.5, 0.37).normalize();
  const point = new THREE.Vector3();
  for (let i = 0; i < STAR_COUNT; i++) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const u = random() * 2 - 1;
      const phi = random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      point.set(s * Math.cos(phi), u, s * Math.sin(phi));
      const band = point.dot(axis);
      if (i % 2 === 0 || random() < Math.exp(-band * band * 14)) break;
    }
    const r = 120 + random() * 20;
    positions[i * 3] = point.x * r;
    positions[i * 3 + 1] = point.y * r;
    positions[i * 3 + 2] = point.z * r;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0x9fb4d8,
    size: 1.3,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

/**
 * The 3D globe. It owns every GPU resource it creates and releases them all in dispose().
 */
export class Globe {
  private readonly renderer: RendererLike;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.5, 400);
  private quatData!: Float32Array;
  private plateCount = 1;
  private quatTexture!: THREE.DataTexture;
  private landUniforms!: Record<string, THREE.IUniform>;
  private outlineUniforms!: Record<string, THREE.IUniform>;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly canvas: HTMLCanvasElement;
  private ghost: THREE.LineSegments | null = null;
  private highlight: SelectionHighlight | null = null;
  /** Everything that belongs to Earth. It moves out onto its circle round the Sun in the wide view. */
  private readonly earth = new THREE.Group();
  private space: SpaceScene | null = null;
  private stars: THREE.Points | null = null;
  private spaceAmount = 0;
  private spaceAngle = 0;
  private readonly lightUniform: THREE.IUniform = { value: new THREE.Vector3(-0.45, 0.55, 0.75).normalize() };
  /** Uniforms that every land and outline material shares: the ground, the ice and the lava. */
  private readonly shared: Record<string, THREE.IUniform> = {
    uRelief: { value: null },
    uReliefOn: { value: 0 },
    uReliefLod: { value: 0 },
    uReliefAmt: { value: 1 },
    uReliefHeight: { value: RELIEF_HEIGHT },
    uGreen: { value: 1 },
    uIceN: { value: 90 },
    uIceS: { value: 90 },
    uIcehouse: { value: 0 },
    uSiteCount: { value: 0 },
    uSiteDir: { value: Array.from({ length: MAX_SITES }, () => new THREE.Vector4()) },
    uSiteInfo: { value: Array.from({ length: MAX_SITES }, () => new THREE.Vector2()) },
    uPatchCount: { value: 0 },
    uPatchDir: { value: Array.from({ length: MAX_SITES }, () => new THREE.Vector4()) },
    uPatchInfo: { value: Array.from({ length: MAX_SITES }, () => new THREE.Vector2()) },
    uTime: { value: 0 },
  };
  private readonly seaUniforms: Record<string, THREE.IUniform> = { uSeaN: { value: 90 }, uSeaS: { value: 90 } };
  private blank: THREE.DataTexture | null = null;
  private reliefTexture: THREE.DataTexture | null = null;
  private reliefShown = true;
  private climateShown = true;
  private readonly scratchA = new THREE.Vector3();
  private readonly scratchNdc = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly sphere = new THREE.Sphere();
  private readonly scratchB = new THREE.Vector3();
  private pixelRatio = 1;
  private contextLost = false;
  private disposed = false;
  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
  };
  private readonly onRestored = () => {
    this.contextLost = false;
  };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly data: DriftData,
    factory: RendererFactory = createWebGLRenderer,
  ) {
    this.canvas = canvas;
    this.renderer = factory(canvas);
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    try {
      this.build();
    } catch (error) {
      // Do not leave a half-built globe holding GPU memory.
      this.dispose();
      throw error;
    }
  }

  private build(): void {
    const data = this.data;

    const plates = Math.max(data.plateCount, 1);
    // Row 0 holds every plate's rotation; row 1 marks (in red) the plates that carry the followed place.
    this.plateCount = plates;
    this.quatData = new Float32Array(plates * 8);
    for (let p = 0; p < plates; p++) this.quatData[p * 4 + 3] = 1;
    this.quatTexture = new THREE.DataTexture(this.quatData, plates, 2, THREE.RGBAFormat, THREE.FloatType);
    this.quatTexture.minFilter = THREE.NearestFilter;
    this.quatTexture.magFilter = THREE.NearestFilter;
    this.quatTexture.generateMipmaps = false;
    this.quatTexture.needsUpdate = true;
    this.disposables.push(this.quatTexture);

    const stars = starField();
    // A Points object does not free its own geometry and material, so track them directly.
    this.track(stars.geometry);
    this.track(stars.material as THREE.Material);
    this.stars = stars;
    this.scene.add(stars);
    const space = new SpaceScene();
    for (const item of space.disposables) this.track(item);
    this.space = space;
    this.scene.add(space.backdrop, space.bodies, this.earth);
    this.earth.add(this.oceanMesh(), this.atmosphereMesh());

    // The followed place's look is part of the globe; it needs only the number of plates.
    const highlight = new SelectionHighlight(data.plateCount);
    this.highlight = highlight;
    for (const item of highlight.disposables) this.track(item);
    for (const object of highlight.objects) this.earth.add(object);
    highlight.setPixelRatio(this.pixelRatio);

    this.landUniforms = this.plateUniforms(1.004, false);
    this.outlineUniforms = this.plateUniforms(1.0075, false);
    const ghostUniforms = this.plateUniforms(1.0075, true);
    ghostUniforms['uAge'] = { value: 0 };

    // A blank 1 x 1 map stands in until the terrain arrives (or if it never does).
    const blank = this.track(new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType));
    blank.needsUpdate = true;
    this.blank = blank;
    this.shared['uRelief']!.value = blank;

    // The baked mesh only has points along the coasts; cut it up so the ground can have hills.
    const landGeometry = this.track(plateGeometry(refineLayer(data.land, REFINE_ANGLE)));
    const landMaterial = this.track(
      new THREE.ShaderMaterial({
        uniforms: this.landUniforms,
        vertexShader: PLATE_VERTEX,
        fragmentShader: LAND_FRAGMENT,
        side: THREE.DoubleSide,
        transparent: true, // pieces fade in and out
      }),
    );
    const land = new THREE.Mesh(landGeometry, landMaterial);
    land.renderOrder = 1;
    this.earth.add(land);

    const lineGeometry = this.track(plateGeometry(data.lines));
    this.outlineUniforms['uColor'] = { value: new THREE.Vector4(0.96, 0.98, 1, 0.3) };
    ghostUniforms['uColor'] = { value: new THREE.Vector4(0.75, 0.9, 1, 0.2) };
    for (const uniforms of [this.outlineUniforms, ghostUniforms]) {
      const material = this.track(
        new THREE.ShaderMaterial({
          uniforms,
          vertexShader: PLATE_VERTEX,
          fragmentShader: OUTLINE_FRAGMENT,
          transparent: true,
          depthWrite: false,
        }),
      );
      const lines = new THREE.LineSegments(lineGeometry, material);
      lines.renderOrder = uniforms === ghostUniforms ? 3 : 2;
      if (uniforms === ghostUniforms) {
        this.ghost = lines;
        lines.visible = false;
      }
      this.earth.add(lines);
    }

    this.setAge(0);
  }

  /** Turn the plates to where they were `age` million years ago. */
  setAge(age: number): void {
    if (this.disposed) return;
    sampleRotations(this.data, age, this.quatData);
    this.quatTexture.needsUpdate = true;
    this.landUniforms['uAge']!.value = age;
    this.outlineUniforms['uAge']!.value = age;
    const look = reliefLook(age);
    this.shared['uReliefLod']!.value = look.lod;
    this.shared['uReliefAmt']!.value = look.amount;
    // No plants grew on land before about 470 million years ago, so the oldest land is bare.
    this.shared['uGreen']!.value = greenAt(age);
  }

  /** Give the globe its terrain, or take it away with null. Without it the land is flat. */
  setRelief(relief: Relief | null): void {
    if (this.disposed) return;
    const old = this.reliefTexture;
    this.reliefTexture = null;
    if (relief) {
      const texture = new THREE.DataTexture(relief.data, relief.width, relief.height, THREE.RedFormat, THREE.UnsignedByteType);
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.unpackAlignment = 1;
      texture.needsUpdate = true;
      this.reliefTexture = texture;
      this.shared['uRelief']!.value = texture;
    } else {
      this.shared['uRelief']!.value = this.blank;
    }
    if (old) {
      old.dispose();
      const at = this.disposables.indexOf(old);
      if (at >= 0) this.disposables.splice(at, 1);
    }
    if (this.reliefTexture) this.disposables.push(this.reliefTexture);
    this.applyLayers();
  }

  /** Show or hide the raised ground, and the ice and lava. */
  setLayers(layers: { relief: boolean; climate: boolean }): void {
    if (this.disposed) return;
    this.reliefShown = layers.relief;
    this.climateShown = layers.climate;
    this.applyLayers();
  }

  /**
   * Freeze the poles as `ice` says, light the provinces that are erupting, and ice over the places where ice
   * has left its mark. `lavaLevels[site.eruption]` and `glacialLevels[site.eruption]` are how active each one is,
   * 0 to 1. Call it as often as the age changes.
   */
  setClimate(
    ice: IceLook | null,
    sites: readonly LavaSite[],
    levels: ArrayLike<number>,
    glacialSites: readonly LavaSite[] = [],
    glacialLevels: ArrayLike<number> = [],
  ): void {
    if (this.disposed) return;
    const show = this.climateShown;
    const shared = this.shared;
    shared['uIceN']!.value = show && ice ? iceLine(ice.north) : 90;
    shared['uIceS']!.value = show && ice ? iceLine(ice.south) : 90;
    shared['uIcehouse']!.value = show && ice ? ice.icehouse : 0;
    this.seaUniforms['uSeaN']!.value = show && ice ? iceLine(ice.seaNorth) : 90;
    this.seaUniforms['uSeaS']!.value = show && ice ? iceLine(ice.seaSouth) : 90;
    shared['uSiteCount']!.value = this.fillSites('uSiteDir', 'uSiteInfo', show ? sites : [], levels);
    shared['uPatchCount']!.value = this.fillSites('uPatchDir', 'uPatchInfo', show ? glacialSites : [], glacialLevels);
  }

  /** Copies places into a pair of uniform arrays and returns how many fit. */
  private fillSites(dirName: string, infoName: string, sites: readonly LavaSite[], levels: ArrayLike<number>): number {
    const dir = this.shared[dirName]!.value as THREE.Vector4[];
    const info = this.shared[infoName]!.value as THREE.Vector2[];
    const count = Math.min(sites.length, MAX_SITES);
    for (let i = 0; i < count; i++) {
      const site = sites[i] as LavaSite;
      dir[i]!.set(site.x, site.y, site.z, site.plate);
      info[i]!.set(site.cosRadius, levels[site.eruption] ?? 0);
    }
    return count;
  }

  private applyLayers(): void {
    this.shared['uReliefOn']!.value = this.reliefShown && this.reliefTexture ? 1 : 0;
  }

  /** Light up these plates (indices into the map's plates), or nothing. They fade in and out one by one. */
  setTracked(plates: readonly number[] | null): void {
    this.highlight?.setTracked(plates);
  }

  /** Mark these spots on the globe with pins (unit vectors in Earth's frame). */
  setPins(positions: readonly Vec3[]): void {
    this.highlight?.setPins(positions);
  }

  /**
   * The point on Earth's surface under a place on the screen, as a unit vector in Earth's own
   * frame, or null if the ray misses (or the view is too far out to pick).
   * @param ndcX -1 at the left edge of the view, 1 at the right
   * @param ndcY -1 at the bottom, 1 at the top
   */
  pointOnEarth(ndcX: number, ndcY: number): Vec3 | null {
    if (this.disposed || this.spaceAmount > 0.5) return null;
    this.raycaster.setFromCamera(this.scratchNdc.set(ndcX, ndcY), this.camera);
    const scale = this.earth.scale.x;
    this.sphere.set(this.earth.position, scale * 1.004);
    const hit = this.raycaster.ray.intersectSphere(this.sphere, this.scratchA);
    if (!hit) return null;
    hit.sub(this.earth.position).divideScalar(scale).normalize();
    return [hit.x, hit.y, hit.z];
  }

  /** Advance the small animations (glow, dimming, the pin's pulse). */
  tick(dt: number): void {
    const highlight = this.highlight;
    if (this.disposed || !highlight) return;
    highlight.tick(dt);
    this.space?.tick(dt);
    this.shared['uTime']!.value = (this.shared['uTime']!.value as number) + dt;
    // Row 1 of the rotation texture carries how lit each plate is.
    const row = this.plateCount * 4;
    for (let p = 0; p < this.plateCount; p++) this.quatData[row + p * 4] = highlight.levels[p] ?? 0;
    this.quatTexture.needsUpdate = true;
    for (const uniforms of [this.landUniforms, this.outlineUniforms]) uniforms['uDim']!.value = highlight.dim;
  }

  /** Show or hide the faint outline of today's coastlines. */
  setGhostVisible(visible: boolean): void {
    if (this.ghost) this.ghost.visible = visible;
  }

  resize(width: number, height: number, pixelRatio: number): void {
    if (this.disposed || !(width > 0) || !(height > 0)) return;
    this.pixelRatio = Math.min(Math.max(pixelRatio, 1), MAX_PIXEL_RATIO);
    this.highlight?.setPixelRatio(this.pixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Nudge the globe up a little so the control panel does not sit on top of it.
    this.camera.setViewOffset(width, height, 0, Math.round(height * 0.07), width, height);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Where Earth is and how far out the view is: 0 is close to Earth, 1 is the wide view of
   * Earth circling the Sun. `angle` is Earth's place on its circle, in radians.
   */
  setSpace(amount: number, angle: number): void {
    if (this.disposed) return;
    this.spaceAmount = Math.min(Math.max(amount, 0), 1);
    this.spaceAngle = angle;
    this.space?.setAmount(this.spaceAmount);
    this.space?.setAngle(angle);
  }

  /**
   * @param orbit the close view, turning around Earth
   * @param wide the wide view, turning around the Sun
   */
  render(orbit: Orbit, wide?: Orbit): void {
    if (this.disposed || this.contextLost) return;
    const e = this.spaceAmount;
    const scale = 1 + EARTH_GROWTH * e;
    // Earth always sits on its circle round the Sun; only the camera moves between the two views.
    const earthPos = this.scratchA.set(Math.cos(this.spaceAngle) * ORBIT_RADIUS, 0, Math.sin(this.spaceAngle) * ORBIT_RADIUS);
    this.earth.position.copy(earthPos);
    this.earth.scale.setScalar(scale);

    const [x, y, z] = orbit.position();
    const closeCamera = this.scratchB.set(x * scale + earthPos.x, y * scale + earthPos.y, z * scale + earthPos.z);
    if (wide && e > 0) {
      const [wx, wy, wz] = wide.position();
      this.camera.position.set(closeCamera.x + (wx - closeCamera.x) * e, closeCamera.y + (wy - closeCamera.y) * e, closeCamera.z + (wz - closeCamera.z) * e);
      this.camera.lookAt(earthPos.x * (1 - e), 0, earthPos.z * (1 - e));
    } else {
      this.camera.position.copy(closeCamera);
      this.camera.lookAt(earthPos);
    }
    this.camera.updateMatrixWorld();
    this.space?.follow(this.camera.position);
    this.stars?.position.copy(this.camera.position);

    // Light comes from the Sun once the wide view shows it; close up it is a steady, flattering light.
    const light = this.lightUniform.value as THREE.Vector3;
    light.set(-0.45, 0.55, 0.75).normalize();
    if (e > 0) {
      const sun = this.scratchB.copy(earthPos).negate().normalize().transformDirection(this.camera.matrixWorldInverse);
      light.lerp(sun, e).normalize();
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** What the renderer currently holds on the GPU. After dispose() this should be empty. */
  gpuStats(): { geometries: number; textures: number } {
    return { ...this.renderer.info.memory };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.scene.clear();
    for (const item of this.disposables) item.dispose();
    this.disposables.length = 0;
    this.highlight = null;
    this.reliefTexture = null;
    this.blank = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private plateUniforms(radius: number, isStatic: boolean): Record<string, THREE.IUniform> {
    return {
      uQuats: { value: this.quatTexture },
      uAge: { value: 0 },
      uRadius: { value: radius },
      uStatic: { value: isStatic ? 1 : 0 },
      uFade: { value: FADE_WINDOW },
      uMaxAge: { value: this.data.maxAge },
      uDim: { value: 0 },
      uAppear: { value: 1 },
      uLight: this.lightUniform,
      ...this.shared,
    };
  }

  private oceanMesh(): THREE.Mesh {
    const geometry = this.track(new THREE.SphereGeometry(1, 96, 64));
    const material = this.track(new THREE.ShaderMaterial({ uniforms: { uLight: this.lightUniform, ...this.seaUniforms }, vertexShader: OCEAN_VERTEX, fragmentShader: OCEAN_FRAGMENT }));
    return new THREE.Mesh(geometry, material);
  }

  private atmosphereMesh(): THREE.Mesh {
    const geometry = this.track(new THREE.SphereGeometry(1.14, 64, 48));
    const material = this.track(
      new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX,
        fragmentShader: ATMOSPHERE_FRAGMENT,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    return new THREE.Mesh(geometry, material);
  }
}
