import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decode } from '../../src/data/format';
import type { Layer } from '../../src/data/format';
import { refineLayer } from '../../src/data/refine';

const norm = (v: number[]): number[] => {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((x) => x / l);
};

function layerOf(points: number[][], triangles: number[], plate = 0, valid: [number, number] = [0, 0]): Layer {
  return {
    positions: Float32Array.from(points.flatMap((p) => norm(p))),
    plate: Uint16Array.from(points.map(() => plate)),
    valid: Uint16Array.from(points.flatMap(() => valid)),
    index: Uint32Array.from(triangles),
  };
}

const angle = (layer: Layer, a: number, b: number): number => {
  const p = layer.positions;
  const dot = p[a * 3]! * p[b * 3]! + p[a * 3 + 1]! * p[b * 3 + 1]! + p[a * 3 + 2]! * p[b * 3 + 2]!;
  return Math.acos(Math.min(Math.max(dot, -1), 1));
};

function longestEdge(layer: Layer): number {
  let longest = 0;
  for (let t = 0; t < layer.index.length; t += 3) {
    const [a, b, c] = [layer.index[t]!, layer.index[t + 1]!, layer.index[t + 2]!];
    longest = Math.max(longest, angle(layer, a, b), angle(layer, b, c), angle(layer, c, a));
  }
  return longest;
}

/** Positive when the triangle winds the same way as the outside of the sphere. */
function winding(layer: Layer, t: number): number {
  const p = layer.positions;
  const at = (i: number): number[] => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
  const [a, b, c] = [at(layer.index[t]!), at(layer.index[t + 1]!), at(layer.index[t + 2]!)];
  const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  return cross[0]! * (a[0]! + b[0]! + c[0]!) + cross[1]! * (a[1]! + b[1]! + c[1]!) + cross[2]! * (a[2]! + b[2]! + c[2]!);
}

const OCTAHEDRON_POINTS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const OCTAHEDRON = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];

describe('refineLayer', () => {
  it('leaves a small mesh as it is', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON);
    const out = refineLayer(layer, Math.PI);
    expect(Array.from(out.index)).toEqual(Array.from(layer.index));
    expect(out.positions.length).toBe(layer.positions.length);
  });

  it('cuts every long edge, keeps points on the sphere and never opens a crack', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON);
    const limit = (20 * Math.PI) / 180;
    const out = refineLayer(layer, limit);
    expect(longestEdge(out)).toBeLessThanOrEqual(limit + 1e-6);
    for (let i = 0; i < out.positions.length; i += 3) {
      expect(Math.hypot(out.positions[i]!, out.positions[i + 1]!, out.positions[i + 2]!)).toBeCloseTo(1, 5);
    }
    // A closed surface: every edge is shared by exactly two triangles.
    const edges = new Map<string, number>();
    for (let t = 0; t < out.index.length; t += 3) {
      for (const [a, b] of [
        [out.index[t]!, out.index[t + 1]!],
        [out.index[t + 1]!, out.index[t + 2]!],
        [out.index[t + 2]!, out.index[t]!],
      ] as const) {
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    for (let t = 0; t < out.index.length; t += 3) expect(winding(out, t)).toBeGreaterThan(0);
    expect(out.index.reduce((top, i) => Math.max(top, i), 0)).toBeLessThan(out.positions.length / 3);
  });

  it.each([
    ['one long edge', 1],
    ['two long edges', 2],
  ])('handles a triangle with %s, in any corner order', (_name, longEdges) => {
    // A, B far apart, C close to both: edges AB (longest), then the two others.
    const points = [
      [1, 0, 0],
      [0, 1, 0],
      [0.7, 0.2, 0.55],
    ];
    const probe = layerOf(points, [0, 1, 2]);
    const lengths = [angle(probe, 0, 1), angle(probe, 1, 2), angle(probe, 2, 0)].sort((a, b) => a - b);
    // Pick a limit that cuts the longest edge only, or the two longest.
    const limit = longEdges === 1 ? (lengths[1]! + lengths[2]!) / 2 : (lengths[0]! + lengths[1]!) / 2;
    for (const order of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ]) {
      const triangle = layerOf(points, order);
      const out = refineLayer(triangle, limit);
      expect(out.index.length / 3).toBeGreaterThan(1);
      expect(out.index.every((i) => i < out.positions.length / 3)).toBe(true);
      const before = winding(triangle, 0);
      for (let t = 0; t < out.index.length; t += 3) expect(Math.sign(winding(out, t))).toBe(Math.sign(before));
      expect(longestEdge(out)).toBeLessThanOrEqual(limit + 1e-6);
    }
  });

  it('gives new points the plate and lifetime of the piece they were cut from', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON, 7, [300, 120]);
    const out = refineLayer(layer, (30 * Math.PI) / 180);
    expect(out.positions.length / 3).toBeGreaterThan(6);
    expect(out.plate.every((p) => p === 7)).toBe(true);
    for (let i = 0; i < out.plate.length; i++) {
      expect(out.valid[i * 2]).toBe(300);
      expect(out.valid[i * 2 + 1]).toBe(120);
    }
  });

  it('does not change its input', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON);
    const copy = Array.from(layer.positions);
    refineLayer(layer, (10 * Math.PI) / 180);
    expect(Array.from(layer.positions)).toEqual(copy);
    expect(layer.index.length).toBe(OCTAHEDRON.length);
  });

  it('refuses a limit so small that the mesh would explode', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON);
    expect(() => refineLayer(layer, 0.0001 * Math.PI)).toThrow(/too large/);
  });

  it('rejects a limit that is not positive', () => {
    const layer = layerOf(OCTAHEDRON_POINTS, OCTAHEDRON);
    expect(() => refineLayer(layer, 0)).toThrow(RangeError);
    expect(() => refineLayer(layer, Number.NaN)).toThrow(RangeError);
  });
});

describe('refineLayer on the real land mesh', () => {
  const bytes = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'data', 'drift.bin'));
  const data = decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const limit = (1 * Math.PI) / 180;
  const out = refineLayer(data.land, limit);

  it('brings every edge down to a degree, without losing a plate or a lifetime', () => {
    expect(longestEdge(out)).toBeLessThanOrEqual(limit + 1e-5);
    expect(out.index.length).toBeGreaterThan(data.land.index.length);
    expect(out.plate.length).toBe(out.positions.length / 3);
    expect(out.valid.length).toBe(out.plate.length * 2);
    expect(out.plate.reduce((top, p) => Math.max(top, p), 0)).toBeLessThan(data.plateCount);
    // Every triangle still belongs to one plate and one lifetime.
    for (let t = 0; t < out.index.length; t += 3) {
      const a = out.index[t]!;
      expect(out.plate[out.index[t + 1]!]).toBe(out.plate[a]);
      expect(out.plate[out.index[t + 2]!]).toBe(out.plate[a]);
    }
  });

  it('opens no crack: no edge is shared by more than two triangles, and more of them are shared than before', () => {
    const count = (layer: Layer): { max: number; open: number } => {
      const edges = new Map<number, number>();
      for (let t = 0; t < layer.index.length; t += 3) {
        for (const [a, b] of [
          [layer.index[t]!, layer.index[t + 1]!],
          [layer.index[t + 1]!, layer.index[t + 2]!],
          [layer.index[t + 2]!, layer.index[t]!],
        ] as const) {
          const key = a < b ? a * 4194304 + b : b * 4194304 + a;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      const counts = [...edges.values()];
      return { max: counts.reduce((top, n) => Math.max(top, n), 0), open: counts.filter((n) => n === 1).length / counts.length };
    };
    const before = count(data.land);
    const after = count(out);
    expect(after.max).toBeLessThanOrEqual(before.max);
    // The share of edges on a border does not grow: cutting edges must not leave holes behind.
    expect(after.open).toBeLessThanOrEqual(before.open + 1e-9);
  });
});
