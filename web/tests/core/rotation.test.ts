import { describe, expect, it } from 'vitest';
import { sampleRotations, slerpInto } from '../../src/core/rotation';
import { fixtureData } from '../helpers';

const yRotation = (deg: number) => {
  const half = (deg * Math.PI) / 360;
  return new Float32Array([0, Math.sin(half), 0, Math.cos(half)]);
};

describe('slerpInto', () => {
  it('returns the endpoints at t=0 and t=1', () => {
    const a = yRotation(0);
    const b = yRotation(90);
    const out = new Float32Array(4);
    slerpInto(a, 0, b, 0, 0, out, 0);
    expect([...out]).toEqual([...a]);
    slerpInto(a, 0, b, 0, 1, out, 0);
    for (let i = 0; i < 4; i++) expect(out[i]).toBeCloseTo(b[i]!, 6);
  });

  it('halfway is half the angle', () => {
    const out = new Float32Array(4);
    slerpInto(yRotation(0), 0, yRotation(90), 0, 0.5, out, 0);
    for (let i = 0; i < 4; i++) expect(out[i]).toBeCloseTo(yRotation(45)[i]!, 6);
  });

  it('takes the short way when the second quaternion is the negated one', () => {
    const b = yRotation(40);
    const negated = b.map((v) => -v);
    const out = new Float32Array(4);
    slerpInto(yRotation(0), 0, negated, 0, 0.5, out, 0);
    for (let i = 0; i < 4; i++) expect(out[i]).toBeCloseTo(yRotation(20)[i]!, 5);
  });

  it('blends straight when the quaternions are almost identical', () => {
    const out = new Float32Array(4);
    slerpInto(yRotation(0), 0, yRotation(0.01), 0, 0.5, out, 0);
    expect(Math.hypot(...out)).toBeCloseTo(1, 6);
    expect(out[1]).toBeCloseTo(yRotation(0.005)[1]!, 6);
  });

  it('works with offsets into larger arrays', () => {
    const big = new Float32Array(12);
    big.set(yRotation(0), 4);
    big.set(yRotation(90), 8);
    const out = new Float32Array(8);
    slerpInto(big, 4, big, 8, 0.5, out, 4);
    expect(out[4 + 1]).toBeCloseTo(Math.sin((45 * Math.PI) / 360), 5);
    expect(out[0]).toBe(0);
  });
});

describe('sampleRotations', () => {
  const data = fixtureData();
  const out = new Float32Array(data.plateCount * 4);

  it('is the identity today', () => {
    sampleRotations(data, 0, out);
    expect([...out]).toEqual([0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('hits the baked steps exactly and blends between them', () => {
    sampleRotations(data, 5, out);
    expect(out[5]).toBeCloseTo(Math.sin((10 * Math.PI) / 180), 4);
    sampleRotations(data, 2.5, out);
    expect(out[5]).toBeCloseTo(Math.sin((5 * Math.PI) / 180), 3);
    expect(out[1]).toBe(0); // plate 0 never moves
  });

  it('clamps ages outside the model', () => {
    const oldest = new Float32Array(out.length);
    sampleRotations(data, 10, oldest);
    sampleRotations(data, 999, out);
    expect([...out]).toEqual([...oldest]);
    sampleRotations(data, -50, out);
    expect([...out]).toEqual([0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('always yields unit quaternions', () => {
    for (let age = 0; age <= 10; age += 0.7) {
      sampleRotations(data, age, out);
      for (let p = 0; p < 2; p++) expect(Math.hypot(out[p * 4]!, out[p * 4 + 1]!, out[p * 4 + 2]!, out[p * 4 + 3]!)).toBeCloseTo(1, 5);
    }
  });
});
