import { describe, expect, it } from 'vitest';
import type { DriftData } from '../../src/data/format';
import { featureFade } from '../../src/core/fade';
import { LandPicker } from '../../src/core/landPicker';
import type { Vec3 } from '../../src/core/geo';
import { fixtureData } from '../helpers';

function normalize([x, y, z]: Vec3): Vec3 {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

function rotate([x, y, z]: Vec3, [qx, qy, qz, qw]: readonly [number, number, number, number]): Vec3 {
  return [
    (1 - 2 * (qy * qy + qz * qz)) * x + 2 * (qx * qy - qz * qw) * y + 2 * (qx * qz + qy * qw) * z,
    2 * (qx * qy + qz * qw) * x + (1 - 2 * (qx * qx + qz * qz)) * y + 2 * (qy * qz - qx * qw) * z,
    2 * (qx * qz - qy * qw) * x + 2 * (qy * qz + qx * qw) * y + (1 - 2 * (qx * qx + qy * qy)) * z,
  ];
}

function close(a: Vec3, b: Vec3, digits = 4): void {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i]!, digits);
}

const data = fixtureData();
/** The middle of plate 0's triangle, and of plate 1's, in the plates' own frames. */
const INSIDE_0 = normalize([0.2, 0.2, 0.9]);
const INSIDE_1 = normalize([0.2, -0.2, -0.9]);
/** Plate 1 is turned by 40 degrees about +y from age 10 on (the oldest baked step). */
const plate1Turn = (): [number, number, number, number] => {
  const at = 2 * data.plateCount * 4 + 4;
  return [data.quats[at]!, data.quats[at + 1]!, data.quats[at + 2]!, data.quats[at + 3]!];
};
/** Old enough that plate 1's land (valid from 10 to 5) is more than half there: fade is (age - 5) / 18. */
const PLATE_1_AGE = 20;

describe('the fixture, as these tests rely on it', () => {
  it('has plate 0 there at every age and plate 1 only part of the time', () => {
    expect(featureFade(0, 10, 0, 10)).toBe(1);
    expect(featureFade(0, 10, 5, 10)).toBe(0);
    expect(featureFade(10, 10, 5, 10)).toBeLessThan(0.5);
    expect(featureFade(PLATE_1_AGE, 10, 5, 10)).toBeGreaterThanOrEqual(0.5);
  });
});

describe('LandPicker.pick', () => {
  const picker = new LandPicker(data);

  it('finds the plate under a point and where that spot sits on the plate (the same, where plates are not turned)', () => {
    const hit = picker.pick(INSIDE_0, 0)!;
    expect(hit.plate).toBe(0);
    close([hit.x, hit.y, hit.z], INSIDE_0, 4);
    const later = picker.pick(INSIDE_0, PLATE_1_AGE)!;
    expect(later.plate).toBe(0);
    close([later.x, later.y, later.z], INSIDE_0, 4);
  });

  it('finds nothing over open sea', () => {
    expect(picker.pick(normalize([1, 0, 0]), 0)).toBeNull();
    expect(picker.pick(normalize([0, 1, 0]), PLATE_1_AGE)).toBeNull();
  });

  it('cannot pick land that is not there yet or no longer (faded out less than half)', () => {
    expect(picker.pick(INSIDE_1, 0)).toBeNull();
    expect(picker.pick(rotate(INSIDE_1, plate1Turn()), 0)).toBeNull();
    expect(picker.pick(rotate(INSIDE_1, plate1Turn()), 10)).toBeNull();
  });

  it('picks the land of a plate that has turned where it is now, and reports where it sits on the plate', () => {
    const turned = rotate(INSIDE_1, plate1Turn());
    const hit = picker.pick(turned, PLATE_1_AGE)!;
    expect(hit.plate).toBe(1);
    close([hit.x, hit.y, hit.z], INSIDE_1, 4);
    expect(Math.hypot(hit.x, hit.y, hit.z)).toBeCloseTo(1, 5);
  });

  it('does not find the plate where it used to be before it turned', () => {
    expect(picker.pick(INSIDE_1, PLATE_1_AGE)).toBeNull();
  });

  it('returns nothing for a point just outside an edge of a triangle', () => {
    expect(picker.pick(normalize([-0.05, 0.2, 0.9]), 0)).toBeNull(); // past the edge in the plane x = 0
    expect(picker.pick(normalize([0.2, -0.05, 0.9]), 0)).toBeNull(); // past the edge in the plane y = 0
    expect(picker.pick(normalize([0.5, 0.5, 0.5]), 0)).toBeNull(); // past the far edge
    expect(picker.pick(normalize([0.2, 0.05, 0.9]), 0)?.plate).toBe(0); // and just inside is found
  });

  it('does not take the opposite side of the globe for a triangle', () => {
    expect(picker.pick(normalize([-0.2, -0.2, -0.9]), 0)).toBeNull();
    expect(picker.pick(normalize([-0.2, -0.2, -0.9]), PLATE_1_AGE)).toBeNull();
  });

  it('builds its lists of triangles once and reuses them', () => {
    const fresh = new LandPicker(data);
    const internals = fresh as unknown as { byPlate: Uint32Array[] | null };
    expect(internals.byPlate).toBeNull();
    fresh.pick(INSIDE_0, 0);
    const first = internals.byPlate;
    expect(first).not.toBeNull();
    expect(first!.map((list) => list.length)).toEqual([3, 3]); // one triangle each
    fresh.pick(INSIDE_0, 0);
    expect(internals.byPlate).toBe(first);
  });
});

describe('LandPicker with the corners of a triangle in either order', () => {
  it('works whichever way round the corners go', () => {
    const reversed: DriftData = { ...data, land: { ...data.land, index: new Uint32Array([0, 2, 1, 3, 5, 4]) } };
    const picker = new LandPicker(reversed);
    expect(picker.pick(INSIDE_0, 0)?.plate).toBe(0);
    expect(picker.pick(normalize([-0.05, 0.2, 0.9]), 0)).toBeNull();
    expect(picker.pick(rotate(INSIDE_1, plate1Turn()), PLATE_1_AGE)?.plate).toBe(1);
    expect(picker.pick(normalize([-0.2, -0.2, -0.9]), 0)).toBeNull();
  });
});

/** Two or more plates, none of them turned, each with land valid at every age. */
function custom(triangles: Array<{ plate: number; corners: Vec3[] }>, plateCount: number): DriftData {
  const positions: number[] = [];
  const plate: number[] = [];
  const valid: number[] = [];
  const index: number[] = [];
  for (const t of triangles) {
    for (const corner of t.corners) {
      index.push(plate.length);
      positions.push(...corner);
      plate.push(t.plate);
      valid.push(10, 0);
    }
  }
  const quats = new Float32Array(data.timeCount * plateCount * 4);
  for (let i = 0; i < data.timeCount * plateCount; i++) quats[i * 4 + 3] = 1;
  return {
    ...data,
    plateCount,
    plateIds: Array.from({ length: plateCount }, (_, i) => i),
    quats,
    land: {
      positions: new Float32Array(positions),
      plate: new Uint16Array(plate),
      valid: new Uint16Array(valid),
      index: new Uint32Array(index),
    },
  };
}

const TRIANGLE: Vec3[] = [[0, 0, 1], [0, 0.6, 0.8], [0.6, 0, 0.8]];
const height = (plate: number): number => {
  const s = Math.sin((plate + 1) * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

describe('LandPicker where plates overlap', () => {
  it('picks the plate that is drawn on top (the one with the larger height offset)', () => {
    const picker = new LandPicker(custom([{ plate: 0, corners: TRIANGLE }, { plate: 1, corners: TRIANGLE }], 2));
    expect(height(0)).not.toBeCloseTo(height(1), 3);
    const expected = height(0) > height(1) ? 0 : 1;
    expect(picker.pick(INSIDE_0, 0)?.plate).toBe(expected);
  });

  it('gives the same answer whichever plate is listed first', () => {
    const picker = new LandPicker(custom([{ plate: 1, corners: TRIANGLE }, { plate: 0, corners: TRIANGLE }], 2));
    const expected = height(0) > height(1) ? 0 : 1;
    expect(picker.pick(INSIDE_0, 0)?.plate).toBe(expected);
  });

  it('still finds the lower plate where the upper one is not', () => {
    const upper = height(0) > height(1) ? 0 : 1;
    const lowerOnly: Vec3[] = [[0, 0, -1], [0, 0.6, -0.8], [0.6, 0, -0.8]];
    const picker = new LandPicker(custom([{ plate: upper, corners: TRIANGLE }, { plate: 1 - upper, corners: lowerOnly }], 2));
    expect(picker.pick(normalize([0.2, 0.2, -0.9]), 0)?.plate).toBe(1 - upper);
  });

  it('skips plates that have no land', () => {
    const picker = new LandPicker(custom([{ plate: 0, corners: TRIANGLE }, { plate: 2, corners: [[0, 0, -1], [0, 0.6, -0.8], [0.6, 0, -0.8]] }], 3));
    const internals = picker as unknown as { triangles(): Uint32Array[] };
    expect(internals.triangles().map((list) => list.length)).toEqual([3, 0, 3]);
    expect(picker.pick(INSIDE_0, 0)?.plate).toBe(0);
    expect(picker.pick(normalize([0.2, 0.2, -0.9]), 0)?.plate).toBe(2);
    expect(picker.pick(normalize([1, 0, 0]), 0)).toBeNull();
  });
});
