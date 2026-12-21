import { describe, expect, it } from 'vitest';
import { lonLatToVec, vecToLonLat, type Vec3 } from '../../src/core/geo';
import { SpotTracker, meanDirection, spotAt, type Spot } from '../../src/core/spots';
import { fixtureData } from '../helpers';

/** Turns a vector by a unit quaternion using the rotation-matrix form, written separately from the code under test. */
function rotate([x, y, z]: Vec3, [qx, qy, qz, qw]: readonly [number, number, number, number]): Vec3 {
  return [
    (1 - 2 * (qy * qy + qz * qz)) * x + 2 * (qx * qy - qz * qw) * y + 2 * (qx * qz + qy * qw) * z,
    2 * (qx * qy + qz * qw) * x + (1 - 2 * (qx * qx + qz * qz)) * y + 2 * (qy * qz - qx * qw) * z,
    2 * (qx * qz - qy * qw) * x + 2 * (qy * qz + qx * qw) * y + (1 - 2 * (qx * qx + qy * qy)) * z,
  ];
}

const data = fixtureData();
const tracker = new SpotTracker(data);

/** The baked rotation of a plate at time step `i`. */
function quatAt(i: number, plate: number): [number, number, number, number] {
  const at = i * data.plateCount * 4 + plate * 4;
  return [data.quats[at]!, data.quats[at + 1]!, data.quats[at + 2]!, data.quats[at + 3]!];
}

function expectClose(a: Vec3, b: Vec3, digits = 4): void {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i]!, digits);
}

describe('spotAt', () => {
  it('builds a unit vector at the given longitude and latitude (degrees)', () => {
    const spot = spotAt(1, 90, 0);
    expect(spot.plate).toBe(1);
    expectClose([spot.x, spot.y, spot.z], [1, 0, 0], 8);
    const tilted = spotAt(0, 30, 45);
    expect(Math.hypot(tilted.x, tilted.y, tilted.z)).toBeCloseTo(1, 10);
    const back = vecToLonLat(tilted.x, tilted.y, tilted.z);
    expect(back.lon).toBeCloseTo((30 * Math.PI) / 180, 8);
    expect(back.lat).toBeCloseTo((45 * Math.PI) / 180, 8);
  });
});

describe('SpotTracker.vectorAt', () => {
  it('returns the spot itself today, where the plates are not turned', () => {
    const spot = spotAt(1, 20, 10);
    expectClose(tracker.vectorAt(spot, 0), [spot.x, spot.y, spot.z], 5);
  });

  it('turns the spot with its plate (checked against a separate rotation)', () => {
    for (const plate of [0, 1]) {
      const spot = spotAt(plate, 150, -30);
      // age 5 is the second baked step, age 10 the third: no blending needed
      for (const [age, step] of [[5, 1], [10, 2]] as const) {
        const expected = rotate([spot.x, spot.y, spot.z], quatAt(step, plate));
        expectClose(tracker.vectorAt(spot, age), expected, 4);
      }
    }
  });

  it('actually moves a spot on the plate that turns, and leaves the still one alone', () => {
    const still = spotAt(0, 20, 10);
    const turning = spotAt(1, 20, 10);
    expectClose(tracker.vectorAt(still, 10), [still.x, still.y, still.z], 5);
    const moved = tracker.vectorAt(turning, 10);
    const dot = moved[0] * turning.x + moved[1] * turning.y + moved[2] * turning.z;
    expect(dot).toBeLessThan(0.999);
  });

  it('blends between the baked steps', () => {
    const spot = spotAt(1, 20, 10);
    const a = tracker.vectorAt(spot, 5);
    const b = tracker.vectorAt(spot, 10);
    const middle = tracker.vectorAt(spot, 7.5);
    // half way along the arc: the middle is closer to each end than the ends are to each other
    const dist = (u: Vec3, v: Vec3) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
    expect(dist(a, middle)).toBeLessThan(dist(a, b));
    expect(dist(middle, b)).toBeLessThan(dist(a, b));
    expect(dist(a, middle)).toBeCloseTo(dist(middle, b), 3);
  });

  it('keeps the spot on the unit sphere at every age', () => {
    const spot = spotAt(1, -70, 33);
    for (let age = 0; age <= 10; age += 0.7) {
      const [x, y, z] = tracker.vectorAt(spot, age);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
    }
  });

  it('clamps ages outside the baked range', () => {
    const spot = spotAt(1, 20, 10);
    expectClose(tracker.vectorAt(spot, -50), tracker.vectorAt(spot, 0), 8);
    expectClose(tracker.vectorAt(spot, 9999), tracker.vectorAt(spot, data.maxAge), 8);
  });
});

describe('SpotTracker.lonLatAt', () => {
  it('agrees with vectorAt, in radians', () => {
    const spot: Spot = spotAt(1, 40, 25);
    for (const age of [0, 3, 10]) {
      const [x, y, z] = tracker.vectorAt(spot, age);
      const expected = vecToLonLat(x, y, z);
      const got = tracker.lonLatAt(spot, age);
      expect(got.lon).toBeCloseTo(expected.lon, 10);
      expect(got.lat).toBeCloseTo(expected.lat, 10);
    }
  });
});

describe('meanDirection', () => {
  it('has no middle of nothing', () => {
    expect(meanDirection([])).toBeNull();
  });

  it('is the point itself for one point', () => {
    const v = lonLatToVec(35, 20);
    const mean = meanDirection([v])!;
    expectClose(mean, v, 10);
  });

  it('lies between two close points, on the unit sphere', () => {
    const a = lonLatToVec(10, 0);
    const b = lonLatToVec(30, 0);
    const mean = meanDirection([a, b])!;
    expect(Math.hypot(...mean)).toBeCloseTo(1, 10);
    const { lon, lat } = vecToLonLat(...mean);
    expect(lon).toBeCloseTo((20 * Math.PI) / 180, 8);
    expect(lat).toBeCloseTo(0, 8);
  });

  it('has no middle for points on opposite sides', () => {
    expect(meanDirection([lonLatToVec(0, 0), lonLatToVec(180, 0)])).toBeNull();
  });

  it('gives up when the points are spread too widely, and not before', () => {
    // Two points at angle t apart have a mean length of cos(t/2) per point; the cut-off is 0.3.
    const apart = (degrees: number) => meanDirection([lonLatToVec(-degrees / 2, 0), lonLatToVec(degrees / 2, 0)]);
    expect(apart(120)).not.toBeNull(); // cos(60deg) = 0.5
    expect(apart(145)).not.toBeNull(); // cos(72.5deg) ~ 0.30 is just past the edge on the near side
    expect(apart(160)).toBeNull(); // cos(80deg) ~ 0.17
  });
});
