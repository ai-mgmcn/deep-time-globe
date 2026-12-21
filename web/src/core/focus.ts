import type { DriftData } from '../data/format';
import { featureFade } from './fade';

export interface LonLat {
  lon: number;
  lat: number;
}

/** If the land is spread so evenly that its average points nowhere, keep the current view. */
const MIN_CONCENTRATION = 0.12;
const MAX_FOCUS_LAT = (50 * Math.PI) / 180;

/**
 * Where most of the land is at any age, so the camera can follow it.
 * Computed once from the baked data: for every time step, the weighted average
 * direction of the plates' land.
 */
export class FocusTracker {
  private readonly table: Float64Array; // [time][4]: weighted sum of unit directions (x, y, z) and the total weight

  constructor(private readonly data: DriftData) {
    const { positions, plate, valid } = data.land;
    // Land that appears and disappears together moves together: handle it as one group.
    interface Group {
      plate: number;
      begin: number;
      end: number;
      count: number;
      x: number;
      y: number;
      z: number;
    }
    const groups = new Map<string, Group>();
    for (let i = 0; i < plate.length; i++) {
      const p = plate[i] as number;
      const begin = valid[i * 2] as number;
      const end = valid[i * 2 + 1] as number;
      const key = `${p}:${begin}:${end}`;
      let group = groups.get(key);
      if (!group) {
        group = { plate: p, begin, end, count: 0, x: 0, y: 0, z: 0 };
        groups.set(key, group);
      }
      group.count += 1;
      group.x += positions[i * 3] as number;
      group.y += positions[i * 3 + 1] as number;
      group.z += positions[i * 3 + 2] as number;
    }
    // Direction of each group's land, as a unit vector; the count keeps its size.
    const list = [...groups.values()].filter((g) => Math.hypot(g.x, g.y, g.z) > 0);
    for (const g of list) {
      const length = Math.hypot(g.x, g.y, g.z);
      g.x /= length;
      g.y /= length;
      g.z /= length;
    }

    this.table = new Float64Array(data.timeCount * 4);
    const stride = data.plateCount * 4;
    for (let t = 0; t < data.timeCount; t++) {
      const age = t * data.step;
      let x = 0;
      let y = 0;
      let z = 0;
      let total = 0;
      for (const g of list) {
        // Land that has not appeared yet (or has gone) does not count.
        const weight = g.count * featureFade(age, g.begin, g.end, data.maxAge);
        if (weight === 0) continue;
        const q = t * stride + g.plate * 4;
        const [rx, ry, rz] = rotate(
          data.quats[q] as number,
          data.quats[q + 1] as number,
          data.quats[q + 2] as number,
          data.quats[q + 3] as number,
          g.x,
          g.y,
          g.z,
        );
        x += weight * rx;
        y += weight * ry;
        z += weight * rz;
        total += weight;
      }
      this.table[t * 4] = x;
      this.table[t * 4 + 1] = y;
      this.table[t * 4 + 2] = z;
      this.table[t * 4 + 3] = total;
    }
  }

  /** The place to look at for `age`, or null when the land is too evenly spread to say. */
  focusAt(age: number): LonLat | null {
    const data = this.data;
    const position = Math.min(Math.max(age, 0), data.maxAge) / data.step;
    const i0 = Math.min(Math.floor(position), data.timeCount - 1);
    const i1 = Math.min(i0 + 1, data.timeCount - 1);
    const f = position - i0;
    const at = (k: number) => lerp(this.table[i0 * 4 + k] as number, this.table[i1 * 4 + k] as number, f);
    const x = at(0);
    const y = at(1);
    const z = at(2);
    const total = at(3);
    const length = Math.hypot(x, y, z);
    if (total <= 0 || length / total < MIN_CONCENTRATION) return null;
    const lat = Math.asin(y / length);
    return { lon: Math.atan2(x, z), lat: Math.min(Math.max(lat, -MAX_FOCUS_LAT), MAX_FOCUS_LAT) };
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rotate(qx: number, qy: number, qz: number, qw: number, vx: number, vy: number, vz: number): [number, number, number] {
  // v + 2 q.xyz x (q.xyz x v + w v)
  const cx = qy * vz - qz * vy + qw * vx;
  const cy = qz * vx - qx * vz + qw * vy;
  const cz = qx * vy - qy * vx + qw * vz;
  return [vx + 2 * (qy * cz - qz * cy), vy + 2 * (qz * cx - qx * cz), vz + 2 * (qx * cy - qy * cx)];
}
