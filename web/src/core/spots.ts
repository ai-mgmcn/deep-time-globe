import type { DriftData } from '../data/format';
import { lonLatToVec, vecToLonLat, type LonLat, type Vec3 } from './geo';
import { slerpInto } from './rotation';

/**
 * A point on a piece of land that someone chose to follow. It is stored where it sits on its
 * plate today (the plate's own frame), so the plate's rotation at any age says where it was.
 */
export interface Spot {
  /** Index into the map's plates. */
  plate: number;
  /** Unit vector, three.js axes. */
  x: number;
  y: number;
  z: number;
}

/** Works out where followed spots were at any age. */
export class SpotTracker {
  private readonly scratch = new Float32Array(4);

  constructor(private readonly map: DriftData) {}

  /** Where the spot was `age` million years ago, as a unit vector. */
  vectorAt(spot: Spot, age: number): Vec3 {
    const { map, scratch } = this;
    const position = Math.min(Math.max(age, 0), map.maxAge) / map.step;
    const i0 = Math.min(Math.floor(position), map.timeCount - 1);
    const i1 = Math.min(i0 + 1, map.timeCount - 1);
    const stride = map.plateCount * 4;
    slerpInto(map.quats, i0 * stride + spot.plate * 4, map.quats, i1 * stride + spot.plate * 4, position - i0, scratch, 0);
    const [qx, qy, qz, qw] = scratch as unknown as [number, number, number, number];
    const { x, y, z } = spot;
    // v + 2 q.xyz x (q.xyz x v + w v)
    const cx = qy * z - qz * y + qw * x;
    const cy = qz * x - qx * z + qw * y;
    const cz = qx * y - qy * x + qw * z;
    return [x + 2 * (qy * cz - qz * cy), y + 2 * (qz * cx - qx * cz), z + 2 * (qx * cy - qy * cx)];
  }

  /** The same, as longitude and latitude in radians. */
  lonLatAt(spot: Spot, age: number): LonLat {
    const [x, y, z] = this.vectorAt(spot, age);
    return vecToLonLat(x, y, z);
  }
}

/** A spot at a given longitude and latitude (degrees) on a plate. Handy for tests and scripts. */
export function spotAt(plate: number, lonDeg: number, latDeg: number): Spot {
  const [x, y, z] = lonLatToVec(lonDeg, latDeg);
  return { plate, x, y, z };
}

/**
 * The direction in the middle of several points on the globe, or null when they are spread
 * so widely that there is no meaningful middle (for example on opposite sides).
 */
export function meanDirection(vectors: readonly Vec3[]): Vec3 | null {
  if (vectors.length === 0) return null;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const v of vectors) {
    x += v[0];
    y += v[1];
    z += v[2];
  }
  const length = Math.hypot(x, y, z);
  if (length < 0.3 * vectors.length) return null;
  return [x / length, y / length, z / length];
}
