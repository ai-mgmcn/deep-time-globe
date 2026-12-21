import { describe, expect, it } from 'vitest';
import { FocusTracker } from '../../src/core/focus';
import type { DriftData } from '../../src/data/format';
import { fixtureData } from '../helpers';

/** One plate whose land is at `dir`, and a rotation per time step. */
function singlePlate(dir: [number, number, number], quats: number[][]): DriftData {
  const data = fixtureData();
  const len = Math.hypot(...dir);
  const unit = dir.map((v) => v / len);
  data.plateCount = 1;
  data.plateIds = [1];
  data.timeCount = quats.length;
  data.maxAge = (quats.length - 1) * data.step;
  data.quats = new Float32Array(quats.flat());
  data.land.positions = new Float32Array([...unit, ...unit, ...unit]);
  data.land.plate = new Uint16Array([0, 0, 0]);
  return data;
}

const identity = [0, 0, 0, 1];
const turnY = (deg: number) => [0, Math.sin((deg * Math.PI) / 360), 0, Math.cos((deg * Math.PI) / 360)];

describe('FocusTracker', () => {
  it('points at the land today', () => {
    const t = new FocusTracker(singlePlate([0, 0, 1], [identity, identity]));
    const f = t.focusAt(0)!;
    expect(f.lon).toBeCloseTo(0, 5);
    expect(f.lat).toBeCloseTo(0, 5);
  });

  it('follows the land as the plate turns', () => {
    const t = new FocusTracker(singlePlate([0, 0, 1], [identity, turnY(90)]));
    expect(t.focusAt(5)!.lon).toBeCloseTo(Math.PI / 2, 4); // +x is east
    const mid = t.focusAt(2.5)!;
    expect(mid.lon).toBeGreaterThan(0.3);
    expect(mid.lon).toBeLessThan(Math.PI / 2);
  });

  it('clamps ages outside the model', () => {
    const t = new FocusTracker(singlePlate([0, 0, 1], [identity, turnY(90)]));
    expect(t.focusAt(999)!.lon).toBeCloseTo(Math.PI / 2, 4);
    expect(t.focusAt(-5)!.lon).toBeCloseTo(0, 5);
  });

  it('does not look straight at the poles', () => {
    const t = new FocusTracker(singlePlate([0, 1, 0.01], [identity, identity]));
    expect(t.focusAt(0)!.lat).toBeCloseTo((50 * Math.PI) / 180, 5);
    const south = new FocusTracker(singlePlate([0, -1, 0.01], [identity, identity]));
    expect(south.focusAt(0)!.lat).toBeCloseTo((-50 * Math.PI) / 180, 5);
  });

  it('gives no answer when the land is spread evenly around the globe', () => {
    const data = fixtureData(); // two plates
    data.land.positions = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1]);
    data.land.valid = new Uint16Array([10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 10, 0]); // all present at every age
    data.quats = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(new FocusTracker(data).focusAt(0)).toBeNull();
  });

  it('does not look at land that has not appeared yet', () => {
    // Plate 0 is at lon 0 and always there. Plate 1 is at lon 90 east and appears 60 million years ago.
    const data = fixtureData();
    data.step = 50;
    data.maxAge = 100;
    data.land.positions = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0]);
    data.land.valid = new Uint16Array([100, 0, 100, 0, 100, 0, 60, 0, 60, 0, 60, 0]);
    data.quats = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const t = new FocusTracker(data);
    expect(t.focusAt(100)!.lon).toBeCloseTo(0, 5); // only plate 0 exists yet
    expect(t.focusAt(0)!.lon).toBeCloseTo(Math.PI / 4, 4); // both exist: halfway between them
    expect(t.focusAt(50)!.lon).toBeGreaterThan(0.1); // plate 1 is fading in
    expect(t.focusAt(50)!.lon).toBeLessThan(Math.PI / 4);
  });

  it('gives no answer when no land exists yet', () => {
    const data = fixtureData();
    data.land.valid = new Uint16Array(12).fill(0); // begin 0: only ever "exists" at age 0 or the fade-in is complete never
    for (let i = 0; i < 6; i++) data.land.valid[i * 2 + 1] = 1; // and ends at 1 Ma
    expect(new FocusTracker(data).focusAt(10)).toBeNull();
  });

  it('ignores plates with no land and works with no land at all', () => {
    const data = fixtureData();
    data.land.plate = new Uint16Array(6); // everything on plate 0, plate 1 has none
    const t = new FocusTracker(data);
    expect(t.focusAt(0)).not.toBeNull();
    data.land.plate = new Uint16Array(0);
    data.land.positions = new Float32Array(0);
    expect(new FocusTracker(data).focusAt(0)).toBeNull();
  });
});
