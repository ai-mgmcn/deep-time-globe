import { describe, expect, it } from 'vitest';
import type { HistoryEvent } from '../../src/content/events';
import {
  Journey,
  MAX_DURATION,
  MIN_DURATION,
  RAMP_SECONDS,
  easedProgress,
  journeyDuration,
  motionPerStep,
  stepWeights,
} from '../../src/core/pacing';
import { fixtureData } from '../helpers';

describe('journeyDuration', () => {
  it('scales with how far back we go and with the speed', () => {
    expect(journeyDuration(500, 'normal')).toBe(45);
    expect(journeyDuration(500, 'calm')).toBe(90);
    expect(journeyDuration(500, 'fast')).toBe(20);
    expect(journeyDuration(250, 'normal')).toBe(22.5);
  });

  it('is never too short or too long', () => {
    expect(journeyDuration(10, 'fast')).toBe(MIN_DURATION);
    expect(journeyDuration(100000, 'calm')).toBe(MAX_DURATION);
  });
});

describe('easedProgress', () => {
  it('starts at 0 and ends at 1', () => {
    expect(easedProgress(-1, 30)).toBe(0);
    expect(easedProgress(0, 30)).toBe(0);
    expect(easedProgress(30, 30)).toBe(1);
    expect(easedProgress(99, 30)).toBe(1);
    expect(easedProgress(5, 0)).toBe(1);
  });

  it('is the middle of the trip at the middle of the time', () => {
    expect(easedProgress(15, 30)).toBeCloseTo(0.5, 10);
  });

  it('never goes backwards and is symmetric', () => {
    let previous = 0;
    for (let t = 0; t <= 30; t += 0.25) {
      const p = easedProgress(t, 30);
      expect(p).toBeGreaterThanOrEqual(previous);
      expect(p + easedProgress(30 - t, 30)).toBeCloseTo(1, 10);
      previous = p;
    }
  });

  it('eases in: the first moments cover less than a cruising moment', () => {
    const early = easedProgress(0.5, 30) - easedProgress(0, 30);
    const cruising = easedProgress(10.5, 30) - easedProgress(10, 30);
    expect(early).toBeLessThan(cruising);
    expect(RAMP_SECONDS).toBeGreaterThan(0);
  });

  it('shortens the ramps for very short trips', () => {
    const p = easedProgress(2, 4);
    expect(p).toBeGreaterThan(0.4);
    expect(p).toBeLessThan(0.6);
  });
});

describe('motionPerStep', () => {
  it('measures how far the land turns between steps, weighted by land per plate', () => {
    const motion = motionPerStep(fixtureData());
    expect(motion).toHaveLength(2);
    // plate 1 turns 20 degrees per step and carries half of the land
    expect(motion[0]).toBeCloseTo(0.5 * ((20 * Math.PI) / 180), 3);
    expect(motion[1]).toBeCloseTo(motion[0]!, 3);
  });

  it('ignores plates that jump instead of moving', () => {
    const data = fixtureData();
    // turn plate 1 by 170 degrees at the last step
    const q = data.quats;
    const half = (170 * Math.PI) / 360;
    q[2 * 8 + 4] = 0;
    q[2 * 8 + 5] = Math.sin(half);
    q[2 * 8 + 6] = 0;
    q[2 * 8 + 7] = Math.cos(half);
    q[8 + 5] = 0;
    q[8 + 7] = 1;
    expect(motionPerStep(data)[1]).toBe(0);
  });

  it('copes with no land at all', () => {
    const data = fixtureData();
    data.land.plate = new Uint16Array(0);
    expect([...motionPerStep(data)]).toEqual([0, 0]);
  });
});

describe('stepWeights', () => {
  const none: HistoryEvent[] = [];

  it('gives busy periods more time than quiet ones', () => {
    const w = stepWeights(Float64Array.from([1, 3]), 5, none);
    expect(w[1]).toBeGreaterThan(w[0]!);
  });

  it('is flat when nothing moves', () => {
    const w = stepWeights(Float64Array.from([0, 0, 0]), 5, none);
    expect([...w]).toEqual([1, 1, 1]);
  });

  it('has a floor so a standstill still takes some time', () => {
    const w = stepWeights(Float64Array.from([0, 100, 100, 100, 100, 100]), 5, none);
    expect(w[0]).toBeGreaterThanOrEqual(0.2);
  });

  it('lingers around slow events only', () => {
    const events: HistoryEvent[] = [
      { age: 50, title: 'a', caption: '', slow: true },
      { age: 100, title: 'b', caption: '', slow: false },
    ];
    const w = stepWeights(new Float64Array(30).fill(1), 5, events);
    expect(w[10]).toBeGreaterThan(2); // near 50 Ma
    expect(w[20]).toBeCloseTo(1, 5); // near 100 Ma, not slow
    expect(w[29]).toBeCloseTo(1, 5);
  });

  it('copes with an empty list', () => {
    expect(stepWeights(new Float64Array(0), 5, none)).toHaveLength(0);
  });
});

describe('Journey', () => {
  const flat = new Float64Array(100).fill(1);

  it('starts at the start age and ends today', () => {
    const j = new Journey(250, 30, 5, flat);
    expect(j.ageAt(0)).toBe(250);
    expect(j.ageAt(30)).toBe(0);
    expect(j.ageAt(100)).toBe(0);
    expect(j.startAge).toBe(250);
    expect(j.duration).toBe(30);
  });

  it('only ever moves forward in time', () => {
    const j = new Journey(250, 30, 5, flat);
    let previous = Infinity;
    for (let t = 0; t <= 30; t += 0.1) {
      const age = j.ageAt(t);
      expect(age).toBeLessThanOrEqual(previous + 1e-9);
      previous = age;
    }
  });

  it('is at half way at half the time with even weights', () => {
    expect(new Journey(250, 30, 5, flat).ageAt(15)).toBeCloseTo(125, 6);
  });

  it('spends longer where the weights are higher', () => {
    const heavyOld = new Float64Array(100).fill(1);
    for (let i = 25; i < 50; i++) heavyOld[i] = 5; // the older half of 250 Myr is slow
    const j = new Journey(250, 30, 5, heavyOld);
    expect(j.ageAt(15)).toBeGreaterThan(125);
  });

  it('handles a start that is not on a baked step', () => {
    const j = new Journey(252, 30, 5, flat);
    expect(j.ageAt(0)).toBe(252);
    expect(j.ageAt(30)).toBe(0);
    expect(j.ageAt(15)).toBeCloseTo(126, 5);
  });

  it('handles starts younger than one step and a start of zero', () => {
    expect(new Journey(3, 10, 5, flat).ageAt(0)).toBe(3);
    expect(new Journey(3, 10, 5, flat).ageAt(10)).toBe(0);
    expect(new Journey(0, 10, 5, flat).ageAt(5)).toBe(0);
  });

  it('works with no weights at all', () => {
    const j = new Journey(20, 10, 5, new Float64Array(0));
    expect(j.ageAt(0)).toBe(20);
    expect(j.ageAt(10)).toBe(0);
  });

  it('survives zero-weight segments without dividing by zero', () => {
    const j = new Journey(20, 10, 5, Float64Array.from([0, 0, 0, 0]));
    expect(Number.isFinite(j.ageAt(5))).toBe(true);
  });
});
