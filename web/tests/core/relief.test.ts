import { describe, expect, it } from 'vitest';
import { RELIEF_MAX_LOD, RELIEF_MIN_AMOUNT, RELIEF_SOFT_AGE, reliefLook } from '../../src/core/relief';

describe('reliefLook', () => {
  it('is sharp and full height today', () => {
    expect(reliefLook(0)).toEqual({ lod: 0, amount: 1 });
    expect(reliefLook(-5)).toEqual({ lod: 0, amount: 1 });
    expect(reliefLook(Number.NaN)).toEqual({ lod: 0, amount: 1 });
  });

  it('is at its softest from the soft age on', () => {
    for (const age of [RELIEF_SOFT_AGE, 700, 1000]) {
      expect(reliefLook(age).lod).toBeCloseTo(RELIEF_MAX_LOD, 10);
      expect(reliefLook(age).amount).toBeCloseTo(RELIEF_MIN_AMOUNT, 10);
    }
  });

  it('softens steadily with age', () => {
    let last = reliefLook(0);
    for (let age = 10; age <= RELIEF_SOFT_AGE; age += 10) {
      const now = reliefLook(age);
      expect(now.lod).toBeGreaterThanOrEqual(last.lod);
      expect(now.amount).toBeLessThanOrEqual(last.amount);
      last = now;
    }
  });
});
