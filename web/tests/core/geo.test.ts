import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_KM,
  describeLatitude,
  distanceKm,
  formatDistance,
  formatLatitude,
  lonLatRadToVec,
  lonLatToVec,
  vecToLonLat,
} from '../../src/core/geo';

const rad = (deg: number) => (deg * Math.PI) / 180;

describe('lonLatToVec', () => {
  it('puts lon 0 on +z, 90 east on +x and the north pole on +y', () => {
    const [x, y, z] = lonLatToVec(0, 0);
    expect([x, y, z]).toEqual([0, 0, 1]);
    const east = lonLatToVec(90, 0);
    expect(east[0]).toBeCloseTo(1);
    expect(east[2]).toBeCloseTo(0);
    const north = lonLatToVec(123, 90);
    expect(north[1]).toBeCloseTo(1);
    expect(Math.hypot(north[0], north[2])).toBeCloseTo(0);
  });

  it('gives unit vectors', () => {
    expect(Math.hypot(...lonLatToVec(-77, 33))).toBeCloseTo(1);
  });
});

describe('lonLatRadToVec', () => {
  it('is the same thing, with angles in radians', () => {
    const a = lonLatToVec(40, -25);
    const b = lonLatRadToVec({ lon: rad(40), lat: rad(-25) });
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 12));
  });
});

describe('vecToLonLat', () => {
  it('turns a direction back into radians', () => {
    const [x, y, z] = lonLatToVec(-100, 52);
    const p = vecToLonLat(x, y, z);
    expect(p.lon).toBeCloseTo(rad(-100), 10);
    expect(p.lat).toBeCloseTo(rad(52), 10);
  });

  it('does not care how long the vector is', () => {
    const p = vecToLonLat(0, 5, 0);
    expect(p.lat).toBeCloseTo(Math.PI / 2);
  });

  it('survives the zero vector and rounding just past 1', () => {
    const zero = vecToLonLat(0, 0, 0);
    expect(Number.isFinite(zero.lon) && Number.isFinite(zero.lat)).toBe(true);
    expect(zero.lat).toBe(0);
    expect(vecToLonLat(1e-9, 1 + 1e-12, 0).lat).toBeLessThanOrEqual(Math.PI / 2);
  });
});

describe('distanceKm', () => {
  it('is zero for the same place', () => {
    expect(distanceKm({ lon: 1, lat: 0.5 }, { lon: 1, lat: 0.5 })).toBeCloseTo(0, 3);
  });

  it('is a quarter of the way round for 90 degrees', () => {
    expect(distanceKm({ lon: 0, lat: 0 }, { lon: Math.PI / 2, lat: 0 })).toBeCloseTo((Math.PI / 2) * EARTH_RADIUS_KM, 3);
  });

  it('is half of the way round for opposite points', () => {
    expect(distanceKm({ lon: 0, lat: 0 }, { lon: Math.PI, lat: 0 })).toBeCloseTo(Math.PI * EARTH_RADIUS_KM, 3);
    expect(distanceKm({ lon: 0, lat: Math.PI / 2 }, { lon: 0, lat: -Math.PI / 2 })).toBeCloseTo(Math.PI * EARTH_RADIUS_KM, 3);
  });

  it('matches a known distance (Paris to New York is about 5,840 km)', () => {
    const paris = { lon: rad(2.35), lat: rad(48.86) };
    const newYork = { lon: rad(-74.0), lat: rad(40.71) };
    expect(distanceKm(paris, newYork)).toBeGreaterThan(5800);
    expect(distanceKm(paris, newYork)).toBeLessThan(5880);
  });
});

describe('latitude in words', () => {
  it('formats short latitudes', () => {
    expect(formatLatitude(rad(19))).toBe('19° N');
    expect(formatLatitude(rad(-42.4))).toBe('42° S');
    expect(formatLatitude(rad(0.2))).toBe('0°');
    expect(formatLatitude(0)).toBe('0°');
  });

  it('describes latitudes in plain words', () => {
    expect(describeLatitude(rad(38))).toBe('about 38° north of the equator');
    expect(describeLatitude(rad(-12.4))).toBe('about 12° south of the equator');
    expect(describeLatitude(rad(0.3))).toBe('right on the equator');
    expect(describeLatitude(0)).toBe('right on the equator');
  });

  it('says so near the poles', () => {
    expect(describeLatitude(rad(89))).toBe('at the North Pole');
    expect(describeLatitude(rad(-90))).toBe('at the South Pole');
    expect(describeLatitude(rad(87))).toBe('about 87° north of the equator');
  });
});

describe('formatDistance', () => {
  it('calls a tiny distance the same spot', () => {
    expect(formatDistance(0)).toBe('about the same spot');
    expect(formatDistance(49.9)).toBe('about the same spot');
  });

  it('rounds to tens below 1000 km and hundreds above', () => {
    expect(formatDistance(50)).toBe('50 km');
    expect(formatDistance(484)).toBe('480 km');
    expect(formatDistance(999)).toBe('1,000 km');
    expect(formatDistance(1000)).toBe('1,000 km');
    expect(formatDistance(5249)).toBe('5,200 km');
    expect(formatDistance(12345)).toBe('12,300 km');
  });
});
