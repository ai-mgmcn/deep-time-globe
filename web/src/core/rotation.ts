import type { DriftData } from '../data/format';

/** Spherical interpolation between two unit quaternions stored at a[ai..] and b[bi..]. */
export function slerpInto(
  a: Float32Array,
  ai: number,
  b: Float32Array,
  bi: number,
  t: number,
  out: Float32Array,
  oi: number,
): void {
  let bx = b[bi] as number;
  let by = b[bi + 1] as number;
  let bz = b[bi + 2] as number;
  let bw = b[bi + 3] as number;
  const ax = a[ai] as number;
  const ay = a[ai + 1] as number;
  const az = a[ai + 2] as number;
  const aw = a[ai + 3] as number;
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let wa: number;
  let wb: number;
  if (dot > 0.9995) {
    // Nearly identical: a straight blend is accurate and avoids dividing by ~0.
    wa = 1 - t;
    wb = t;
  } else {
    const theta = Math.acos(dot);
    const sinTheta = Math.sin(theta);
    wa = Math.sin((1 - t) * theta) / sinTheta;
    wb = Math.sin(t * theta) / sinTheta;
  }
  const x = wa * ax + wb * bx;
  const y = wa * ay + wb * by;
  const z = wa * az + wb * bz;
  const w = wa * aw + wb * bw;
  const inv = 1 / Math.hypot(x, y, z, w);
  out[oi] = x * inv;
  out[oi + 1] = y * inv;
  out[oi + 2] = z * inv;
  out[oi + 3] = w * inv;
}

/**
 * Write every plate's rotation at `age` (million years ago) into `out`.
 * `out` must hold plateCount * 4 floats and is reused every frame, so nothing is allocated.
 */
export function sampleRotations(data: DriftData, age: number, out: Float32Array): void {
  const clamped = Math.min(Math.max(age, 0), data.maxAge);
  const position = clamped / data.step;
  const i0 = Math.min(Math.floor(position), data.timeCount - 1);
  const i1 = Math.min(i0 + 1, data.timeCount - 1);
  const t = position - i0;
  const stride = data.plateCount * 4;
  for (let p = 0; p < data.plateCount; p++) {
    slerpInto(data.quats, i0 * stride + p * 4, data.quats, i1 * stride + p * 4, t, out, p * 4);
  }
}
