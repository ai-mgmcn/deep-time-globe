import type { DriftData } from '../data/format';
import { featureFade } from './fade';
import type { Vec3 } from './geo';
import { sampleRotations } from './rotation';
import type { Spot } from './spots';

/** Land that is less than this visible is not there yet (or no longer), so it cannot be picked. */
const MIN_VISIBLE = 0.5;

/** The same small per-plate height offset the shaders use, so the plate drawn on top is the one picked. */
function plateHeight(plate: number): number {
  const s = Math.sin((plate + 1) * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Finds which piece of land is at a point on the globe at a given age. Pieces of land are the
 * plates' coast polygons in the map file; nothing here knows about borders or names.
 */
export class LandPicker {
  /** For every plate, the triangles (as vertex-index triples) that belong to it. */
  private byPlate: Uint32Array[] | null = null;
  private readonly rotations: Float32Array;

  constructor(private readonly map: DriftData) {
    this.rotations = new Float32Array(Math.max(map.plateCount, 1) * 4);
  }

  private triangles(): Uint32Array[] {
    if (this.byPlate) return this.byPlate;
    const { index, plate } = this.map.land;
    const counts = new Uint32Array(this.map.plateCount);
    for (let t = 0; t < index.length; t += 3) counts[plate[index[t] as number] as number]! += 1;
    const lists = Array.from(counts, (n) => new Uint32Array(n * 3));
    const filled = new Uint32Array(this.map.plateCount);
    for (let t = 0; t < index.length; t += 3) {
      const p = plate[index[t] as number] as number;
      const list = lists[p]!;
      const at = filled[p]! * 3;
      list[at] = index[t] as number;
      list[at + 1] = index[t + 1] as number;
      list[at + 2] = index[t + 2] as number;
      filled[p]! += 1;
    }
    this.byPlate = lists;
    return lists;
  }

  /**
   * @param point a unit vector on the globe as it looks at `age`
   * @returns the plate under it and where that spot sits on the plate today, or null over open sea
   */
  pick(point: Vec3, age: number): Spot | null {
    const { map, rotations } = this;
    const { positions, valid } = map.land;
    sampleRotations(map, age, rotations);
    let best: (Spot & { height: number }) | null = null;
    this.triangles().forEach((list, plate) => {
      if (list.length === 0) return;
      // Turn the point back by the plate's rotation, so it can be compared with the plate's own coordinates.
      const qx = -(rotations[plate * 4] as number);
      const qy = -(rotations[plate * 4 + 1] as number);
      const qz = -(rotations[plate * 4 + 2] as number);
      const qw = rotations[plate * 4 + 3] as number;
      const [px, py, pz] = point;
      const cx = qy * pz - qz * py + qw * px;
      const cy = qz * px - qx * pz + qw * py;
      const cz = qx * py - qy * px + qw * pz;
      const x = px + 2 * (qy * cz - qz * cy);
      const y = py + 2 * (qz * cx - qx * cz);
      const z = pz + 2 * (qx * cy - qy * cx);
      const height = plateHeight(plate);
      if (best && best.height >= height) return;
      for (let t = 0; t < list.length; t += 3) {
        const a = (list[t] as number) * 3;
        const b = (list[t + 1] as number) * 3;
        const c = (list[t + 2] as number) * 3;
        const v = list[t] as number;
        if (featureFade(age, valid[v * 2] as number, valid[v * 2 + 1] as number, map.maxAge) < MIN_VISIBLE) continue;
        if (inside(positions, a, b, c, x, y, z)) {
          best = { plate, x, y, z, height };
          break;
        }
      }
    });
    if (!best) return null;
    const { plate, x, y, z } = best as Spot;
    return { plate, x, y, z };
  }
}

/** Is the unit vector (x, y, z) inside the small spherical triangle whose corners start at a, b, c in `p`? */
function inside(p: Float32Array, a: number, b: number, c: number, x: number, y: number, z: number): boolean {
  const ax = p[a] as number, ay = p[a + 1] as number, az = p[a + 2] as number;
  const bx = p[b] as number, by = p[b + 1] as number, bz = p[b + 2] as number;
  const cx = p[c] as number, cy = p[c + 1] as number, cz = p[c + 2] as number;
  // Which way round the corners go: the sign of their triple product.
  const side = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx) >= 0 ? 1 : -1;
  const ab = (ay * bz - az * by) * x + (az * bx - ax * bz) * y + (ax * by - ay * bx) * z;
  if (ab * side < 0) return false;
  const bc = (by * cz - bz * cy) * x + (bz * cx - bx * cz) * y + (bx * cy - by * cx) * z;
  if (bc * side < 0) return false;
  const ca = (cy * az - cz * ay) * x + (cz * ax - cx * az) * y + (cx * ay - cy * ax) * z;
  return ca * side >= 0;
}
