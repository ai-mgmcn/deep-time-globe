import * as THREE from 'three';
import type { Vec3 } from '../core/geo';
import { PIN_FRAGMENT, PIN_VERTEX } from './shaders';

/** Seconds for a newly followed piece of land to light up. */
const APPEAR_SECONDS = 0.7;
/** Seconds for the rest of the map to step back. */
const DIM_SECONDS = 0.5;
const PIN_RADIUS = 1.013;
const PIN_SIZE = 44;
/** The most pins at once. */
export const MAX_PINS = 16;

/**
 * The look of the land someone is following: its plates glow, the rest of the map steps back, and a
 * small pin marks each chosen spot. It keeps a mask (one byte per plate, which the globe copies into
 * its rotation texture) and a set of pins, and lists what to free.
 */
export class SelectionHighlight {
  readonly objects: THREE.Object3D[] = [];
  readonly disposables: Array<{ dispose(): void }> = [];
  /** One byte per plate: 1 when the plate is being followed. */
  readonly mask: Uint8Array;
  /** How far each plate has lit up, 0 to 1. It eases toward the mask, so plates fade in and out one by one. */
  readonly levels: Float32Array;
  private readonly pinPosition: THREE.BufferAttribute;
  private readonly pins: THREE.Points;
  private readonly pinUniforms: Record<string, THREE.IUniform>;
  private dimValue = 0;
  private time = 0;
  private active = false;

  constructor(plateCount: number) {
    this.mask = new Uint8Array(Math.max(plateCount, 1));
    this.levels = new Float32Array(this.mask.length);

    const pinGeometry = new THREE.BufferGeometry();
    this.pinPosition = new THREE.BufferAttribute(new Float32Array(MAX_PINS * 3), 3);
    this.pinPosition.setUsage(THREE.DynamicDrawUsage);
    pinGeometry.setAttribute('position', this.pinPosition);
    pinGeometry.setDrawRange(0, 0);
    this.pinUniforms = {
      uSize: { value: PIN_SIZE },
      uPulse: { value: 0 },
      uAppear: { value: 0 },
      uColor: { value: new THREE.Color(0.45, 0.85, 1) },
    };
    const pinMaterial = new THREE.ShaderMaterial({
      uniforms: this.pinUniforms,
      vertexShader: PIN_VERTEX,
      fragmentShader: PIN_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    this.pins = new THREE.Points(pinGeometry, pinMaterial);
    this.pins.renderOrder = 6;
    this.pins.frustumCulled = false;
    this.pins.visible = false;
    this.objects.push(this.pins);
    this.disposables.push(pinGeometry, pinMaterial);
  }

  /** How visible the pins should be, 0 to 1 (eased): as visible as the most lit plate. */
  get appear(): number {
    let top = 0;
    for (const level of this.levels) if (level > top) top = level;
    return top * top * (3 - 2 * top);
  }

  /** How far the rest of the map should step back, 0 to 1. */
  get dim(): number {
    return this.dimValue;
  }

  get tracking(): boolean {
    return this.active;
  }

  /** Light up these plates (indices), or switch everything off with null or an empty list. */
  setTracked(plates: readonly number[] | null): void {
    this.mask.fill(0);
    let count = 0;
    if (plates) {
      for (const p of plates) {
        if (Number.isInteger(p) && p >= 0 && p < this.mask.length && !this.mask[p]) {
          this.mask[p] = 1;
          count += 1;
        }
      }
    }
    this.active = count > 0;
    if (!this.active) {
      this.pins.visible = false;
      this.pins.geometry.setDrawRange(0, 0);
    }
  }

  /** Where the pins sit (unit vectors). An empty list hides them. */
  setPins(positions: readonly Vec3[]): void {
    const count = this.active ? Math.min(positions.length, MAX_PINS) : 0;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = positions[i] as Vec3;
      this.pinPosition.setXYZ(i, x * PIN_RADIUS, y * PIN_RADIUS, z * PIN_RADIUS);
    }
    this.pinPosition.needsUpdate = true;
    this.pins.geometry.setDrawRange(0, count);
    this.pins.visible = count > 0;
  }

  /** Marker size follows the screen's pixel density so it looks the same everywhere. */
  setPixelRatio(ratio: number): void {
    this.pinUniforms['uSize']!.value = PIN_SIZE * ratio;
  }

  tick(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    const move = dt / APPEAR_SECONDS;
    for (let p = 0; p < this.levels.length; p++) {
      const target = this.mask[p] as number;
      const level = this.levels[p] as number;
      this.levels[p] = level < target ? Math.min(level + move, target) : Math.max(level - move, target);
    }
    const target = this.active ? 1 : 0;
    const step = dt / DIM_SECONDS;
    this.dimValue = this.dimValue < target ? Math.min(this.dimValue + step, target) : Math.max(this.dimValue - step, target);
    this.pinUniforms['uAppear']!.value = this.appear;
    this.pinUniforms['uPulse']!.value = 0.5 + 0.5 * Math.sin(this.time * 3.2);
  }
}
