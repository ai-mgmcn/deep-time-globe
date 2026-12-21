import { describe, expect, it } from 'vitest';
import { FADE_WINDOW, featureFade } from '../../src/core/fade';

describe('featureFade', () => {
  it('land that has always been there is always fully visible', () => {
    for (const age of [0, 100, 1000]) expect(featureFade(age, 1000, 0, 1000)).toBe(1);
  });

  it('appears gradually as time moves forward past its start', () => {
    // begin = 600: nothing before it (older ages), fully there FADE_WINDOW later (younger)
    expect(featureFade(700, 600, 0, 1000)).toBe(0);
    expect(featureFade(600, 600, 0, 1000)).toBe(0);
    expect(featureFade(600 - FADE_WINDOW / 2, 600, 0, 1000)).toBeCloseTo(0.5, 10);
    expect(featureFade(600 - FADE_WINDOW, 600, 0, 1000)).toBe(1);
    expect(featureFade(10, 600, 0, 1000)).toBe(1);
  });

  it('fades out before its end', () => {
    expect(featureFade(200, 1000, 100, 1000)).toBe(1);
    expect(featureFade(100 + FADE_WINDOW / 2, 1000, 100, 1000)).toBeCloseTo(0.5, 10);
    expect(featureFade(100, 1000, 100, 1000)).toBe(0);
    expect(featureFade(50, 1000, 100, 1000)).toBe(0);
  });

  it('is gentle: it rises smoothly with no jump anywhere', () => {
    let previous = 0;
    for (let age = 700; age >= 560; age -= 1) {
      const v = featureFade(age, 600, 0, 1000);
      expect(v - previous).toBeLessThanOrEqual(1 / FADE_WINDOW + 1e-9);
      expect(v).toBeGreaterThanOrEqual(previous);
      previous = v;
    }
  });

  it('accepts a different window', () => {
    expect(featureFade(595, 600, 0, 1000, 10)).toBeCloseTo(0.5, 10);
  });
});
