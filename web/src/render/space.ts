import * as THREE from 'three';
import { GALAXY_FRAGMENT, GALAXY_VERTEX, OCEAN_VERTEX, PLANET_FRAGMENT, PLANET_VERTEX, RING_FRAGMENT, SUN_FRAGMENT, SUN_GLOW_FRAGMENT } from './shaders';

/** Distance from the Sun to Earth's circle, and the Sun's size. Chosen to look good, not to scale. */
export const ORBIT_RADIUS = 14.5;
export const SUN_RADIUS = 3.2;

interface PlanetSpec {
  name: string;
  /** Distance from the Sun and size, stylised so that all of them fit in one picture. */
  orbit: number;
  size: number;
  /** How fast it goes round compared with Earth (Earth is 1). */
  pace: number;
  color: [number, number, number];
  /** Stripes (gas giants), 0 for none. */
  bands: number;
  /** Where it starts on its circle, in radians. */
  start: number;
  rings?: boolean;
}

/** The other planets everyone knows. Only Earth has a plate story so far. */
export const PLANETS: readonly PlanetSpec[] = [
  { name: 'Mercury', orbit: 6.5, size: 0.7, pace: 4.15, color: [0.62, 0.58, 0.54], bands: 0, start: 2.1 },
  { name: 'Venus', orbit: 10, size: 1.6, pace: 1.63, color: [0.9, 0.74, 0.46], bands: 0, start: 4.4 },
  { name: 'Mars', orbit: 19.5, size: 1.0, pace: 0.53, color: [0.82, 0.38, 0.22], bands: 0, start: 1.2 },
  { name: 'Jupiter', orbit: 27, size: 3.0, pace: 0.084, color: [0.86, 0.72, 0.58], bands: 9, start: 5.3 },
  { name: 'Saturn', orbit: 34, size: 2.5, pace: 0.034, color: [0.9, 0.82, 0.62], bands: 7, start: 3.3, rings: true },
  { name: 'Uranus', orbit: 40, size: 1.9, pace: 0.012, color: [0.6, 0.85, 0.9], bands: 0, start: 0.4 },
  { name: 'Neptune', orbit: 45, size: 1.9, pace: 0.006, color: [0.3, 0.45, 0.95], bands: 0, start: 5.9 },
];
const RING_POINTS = 256;

/** The bodies grow from nothing as the view widens (they are solid, so they cannot fade): 0 to 1 over the first half. */
function grow(amount: number): number {
  const t = Math.min(Math.max(amount / 0.5, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * The wide view: the Sun, Earth's path round it and a soft Milky Way behind everything.
 * It owns its GPU resources and lists them for disposal.
 */
export class SpaceScene {
  /** Sun, glow and orbit ring. Hidden while looking close at Earth. */
  readonly bodies = new THREE.Group();
  /** The Milky Way sphere. It is moved to the camera every frame so it always looks infinitely far. */
  readonly backdrop: THREE.Mesh;
  readonly disposables: Array<{ dispose(): void }> = [];
  private readonly sunUniforms: Record<string, THREE.IUniform> = { uTime: { value: 0 } };
  private readonly glowUniforms: Record<string, THREE.IUniform> = { uOpacity: { value: 0 } };
  private readonly ringMaterial: THREE.LineBasicMaterial;
  private readonly sun: THREE.Mesh;
  private readonly planets: Array<{ spec: PlanetSpec; mesh: THREE.Object3D; uniforms: Record<string, THREE.IUniform> }> = [];
  private readonly ringUniforms: Record<string, THREE.IUniform>[] = [];
  private time = 0;

  constructor() {
    const sunGeometry = new THREE.SphereGeometry(SUN_RADIUS, 64, 48);
    const sunMaterial = new THREE.ShaderMaterial({
      uniforms: this.sunUniforms,
      vertexShader: OCEAN_VERTEX,
      fragmentShader: SUN_FRAGMENT,
    });
    this.sun = new THREE.Mesh(sunGeometry, sunMaterial);
    this.sun.renderOrder = 1;

    const glowGeometry = new THREE.SphereGeometry(SUN_RADIUS * 1.7, 48, 32);
    const glowMaterial = new THREE.ShaderMaterial({
      uniforms: this.glowUniforms,
      vertexShader: OCEAN_VERTEX,
      fragmentShader: SUN_GLOW_FRAGMENT,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const glow = new THREE.Mesh(glowGeometry, glowMaterial);
    glow.renderOrder = 1;

    const ringPoints: THREE.Vector3[] = [];
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2;
      ringPoints.push(new THREE.Vector3(Math.cos(a) * ORBIT_RADIUS, 0, Math.sin(a) * ORBIT_RADIUS));
    }
    const ringGeometry = new THREE.BufferGeometry().setFromPoints(ringPoints);
    this.ringMaterial = new THREE.LineBasicMaterial({ color: 0x8fd4ff, transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.LineLoop(ringGeometry, this.ringMaterial);
    ring.renderOrder = 1;

    this.bodies.add(this.sun, glow, ring);

    // The other planets: one shared sphere, one shared circle for the paths, one material each.
    const ballGeometry = new THREE.SphereGeometry(1, 40, 28);
    const pathGeometry = ringGeometry;
    this.disposables.push(ballGeometry);
    const ringDisc = new THREE.RingGeometry(1.35, 2.15, 64);
    this.disposables.push(ringDisc);
    for (const spec of PLANETS) {
      const uniforms: Record<string, THREE.IUniform> = {
        uColor: { value: new THREE.Color(...spec.color) },
        uBands: { value: spec.bands },
      };
      // Planets are solid balls: opaque, and they hide whatever is behind them.
      const material = new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VERTEX, fragmentShader: PLANET_FRAGMENT });
      this.disposables.push(material);
      const ball = new THREE.Mesh(ballGeometry, material);
      ball.scale.setScalar(spec.size);
      ball.renderOrder = 1;
      const holder = new THREE.Group();
      holder.add(ball);
      if (spec.rings) {
        const ringUniform: Record<string, THREE.IUniform> = { uOpacity: { value: 0 } };
        const ringMaterial = new THREE.ShaderMaterial({ uniforms: ringUniform, vertexShader: PLANET_VERTEX, fragmentShader: RING_FRAGMENT, side: THREE.DoubleSide, transparent: true, depthWrite: false });
        this.disposables.push(ringMaterial);
        const disc = new THREE.Mesh(ringDisc, ringMaterial);
        disc.scale.setScalar(spec.size);
        disc.rotation.set(Math.PI / 2 + 0.45, 0, 0.3);
        disc.renderOrder = 1;
        holder.add(disc);
        this.ringUniforms.push(ringUniform);
      }
      const path = new THREE.LineLoop(pathGeometry, this.ringMaterial);
      path.scale.set(spec.orbit / ORBIT_RADIUS, 1, spec.orbit / ORBIT_RADIUS);
      path.renderOrder = 1;
      this.bodies.add(holder, path);
      this.planets.push({ spec, mesh: holder, uniforms });
    }
    this.setAngle(0);
    this.bodies.visible = false;

    const galaxyGeometry = new THREE.SphereGeometry(200, 48, 32);
    const galaxyMaterial = new THREE.ShaderMaterial({
      vertexShader: GALAXY_VERTEX,
      fragmentShader: GALAXY_FRAGMENT,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      // Not "transparent": transparent objects are drawn after every opaque one, which would paint the
      // sky over the solid Earth. As an opaque object it is drawn first (lowest render order) and Earth covers it.
      transparent: false,
      depthWrite: false,
      depthTest: false,
    });
    this.backdrop = new THREE.Mesh(galaxyGeometry, galaxyMaterial);
    this.backdrop.renderOrder = -10;
    this.backdrop.frustumCulled = false;

    this.disposables.push(sunGeometry, sunMaterial, glowGeometry, glowMaterial, ringGeometry, this.ringMaterial, galaxyGeometry, galaxyMaterial);
  }

  /** `amount` is 0 close to Earth and 1 in the wide view. */
  setAmount(amount: number): void {
    this.bodies.visible = amount > 0.01;
    this.glowUniforms['uOpacity']!.value = amount;
    this.ringMaterial.opacity = 0.3 * amount;
    const size = grow(amount);
    this.sun.scale.setScalar(size * (0.4 + 0.6 * amount));
    for (const planet of this.planets) planet.mesh.scale.setScalar(size);
    for (const uniforms of this.ringUniforms) uniforms['uOpacity']!.value = amount;
  }

  /** Place every planet on its circle. `earthAngle` is how far Earth has gone round; the others keep their own pace. */
  setAngle(earthAngle: number): void {
    for (const { spec, mesh } of this.planets) {
      const a = spec.start + earthAngle * spec.pace;
      mesh.position.set(Math.cos(a) * spec.orbit, 0, Math.sin(a) * spec.orbit);
    }
  }

  tick(dt: number): void {
    if (dt > 0) this.time += dt;
    this.sunUniforms['uTime']!.value = this.time;
  }

  /** Keep the sky centred on the camera. */
  follow(position: THREE.Vector3): void {
    this.backdrop.position.copy(position);
  }
}
