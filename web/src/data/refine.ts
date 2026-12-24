import type { Layer } from './format';

/** Splitting stops after this many rounds, whatever the triangles look like. */
const MAX_ROUNDS = 14;
/** A refined mesh may not grow past this many triangles (a mistyped limit must not eat all memory). */
export const MAX_TRIANGLES = 2_000_000;
/** Edge keys are a * KEY_BASE + b, which stays exact for meshes under 2^26 points. */
const KEY_BASE = 67108864;

/**
 * Cuts the triangles of a land mesh into smaller ones so that the ground can be raised and lowered
 * (the baked mesh only has points along the coastlines). Every edge longer than `maxAngle` (radians,
 * measured as an arc on the unit sphere) is cut in two, and the two triangles on either side of an
 * edge share the new point, so no cracks open between them. New points keep the plate and the
 * lifetime of the piece they were cut from.
 *
 * The input is not changed. Throws a RangeError if the result would pass MAX_TRIANGLES.
 */
export function refineLayer(layer: Layer, maxAngle: number): Layer {
  if (!(maxAngle > 0)) throw new RangeError('maxAngle must be positive');
  const maxChord = 2 * Math.sin(Math.min(maxAngle, Math.PI) / 2);
  const maxChordSquared = maxChord * maxChord;

  const positions: number[] = Array.from(layer.positions);
  const plate: number[] = Array.from(layer.plate);
  const valid: number[] = Array.from(layer.valid);
  let triangles: number[] = Array.from(layer.index);

  const chordSquared = (a: number, b: number): number => {
    const dx = (positions[a * 3] as number) - (positions[b * 3] as number);
    const dy = (positions[a * 3 + 1] as number) - (positions[b * 3 + 1] as number);
    const dz = (positions[a * 3 + 2] as number) - (positions[b * 3 + 2] as number);
    return dx * dx + dy * dy + dz * dz;
  };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const midpoints = new Map<number, number>();
    let split = false;
    /** The point halfway along edge a-b if the edge is too long, otherwise -1. */
    const cut = (a: number, b: number): number => {
      if (chordSquared(a, b) <= maxChordSquared) return -1;
      const key = a < b ? a * KEY_BASE + b : b * KEY_BASE + a;
      let mid = midpoints.get(key);
      if (mid === undefined) {
        mid = plate.length;
        const x = ((positions[a * 3] as number) + (positions[b * 3] as number)) / 2;
        const y = ((positions[a * 3 + 1] as number) + (positions[b * 3 + 1] as number)) / 2;
        const z = ((positions[a * 3 + 2] as number) + (positions[b * 3 + 2] as number)) / 2;
        const length = Math.hypot(x, y, z) || 1;
        positions.push(x / length, y / length, z / length);
        plate.push(plate[a] as number);
        valid.push(valid[a * 2] as number, valid[a * 2 + 1] as number);
        midpoints.set(key, mid);
      }
      return mid;
    };

    const next: number[] = [];
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t] as number;
      const b = triangles[t + 1] as number;
      const c = triangles[t + 2] as number;
      const ab = cut(a, b);
      const bc = cut(b, c);
      const ca = cut(c, a);
      const count = (ab >= 0 ? 1 : 0) + (bc >= 0 ? 1 : 0) + (ca >= 0 ? 1 : 0);
      if (count === 0) {
        next.push(a, b, c);
        continue;
      }
      split = true;
      if (count === 3) {
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      } else if (count === 1) {
        // Rotate so that the cut edge is a-b and the opposite corner is c.
        if (ab >= 0) next.push(a, ab, c, ab, b, c);
        else if (bc >= 0) next.push(b, bc, a, bc, c, a);
        else next.push(c, ca, b, ca, a, b);
      } else {
        // Two cut edges: rotate so that the uncut edge is c-a, then cut the leftover four-sided piece
        // along its shorter diagonal.
        let p = a;
        let q = b;
        let r = c;
        let m1 = ab;
        let m2 = bc;
        if (ab < 0) {
          p = b;
          q = c;
          r = a;
          m1 = bc;
          m2 = ca;
        } else if (bc < 0) {
          p = c;
          q = a;
          r = b;
          m1 = ca;
          m2 = ab;
        }
        // Now edges p-q (point m1) and q-r (point m2) are cut; r-p is whole.
        next.push(m1, q, m2);
        if (chordSquared(p, m2) <= chordSquared(m1, r)) next.push(p, m1, m2, p, m2, r);
        else next.push(p, m1, r, m1, m2, r);
      }
      // Stop as soon as it is too big, not after the whole round has been built.
      if (next.length > MAX_TRIANGLES * 3) throw new RangeError('the refined mesh would be too large');
    }
    triangles = next;
    if (!split) break;
  }

  return {
    positions: Float32Array.from(positions),
    plate: Uint16Array.from(plate),
    valid: Uint16Array.from(valid),
    index: Uint32Array.from(triangles),
  };
}
