import { describe, expect, it } from 'vitest';
import { GLIDE_SECONDS, ORBIT_SECONDS, SpaceView } from '../../src/core/space';

describe('SpaceView', () => {
  it('starts close to Earth, or in the wide view when asked', () => {
    const close = new SpaceView();
    expect([close.amount, close.inSpace, close.moving]).toEqual([0, false, false]);
    const wide = new SpaceView(true);
    expect([wide.amount, wide.inSpace, wide.moving]).toEqual([1, true, false]);
  });

  it('glides out and back, smoothly and never past the ends', () => {
    const view = new SpaceView();
    view.toggle();
    expect(view.inSpace).toBe(true);
    expect(view.moving).toBe(true);
    let last = 0;
    const steps = Math.ceil(GLIDE_SECONDS * 60);
    for (let i = 0; i < steps / 2; i++) {
      view.update(1 / 60);
      expect(view.amount).toBeGreaterThanOrEqual(last);
      last = view.amount;
    }
    // Eased: slower than a straight line at the start, and half way through it is half way.
    expect(last).toBeGreaterThan(0.4);
    expect(last).toBeLessThan(0.6);
    for (let i = 0; i < steps * 2; i++) view.update(1 / 60);
    expect(view.amount).toBe(1);
    expect(view.moving).toBe(false);

    view.toggle();
    view.update(10);
    expect(view.amount).toBe(0);
    expect(view.inSpace).toBe(false);
  });

  it('starts slowly: the first moments move less than a straight line would', () => {
    const view = new SpaceView();
    view.set(true);
    view.update(GLIDE_SECONDS * 0.1);
    expect(view.amount).toBeLessThan(0.1);
  });

  it('can turn around half way', () => {
    const view = new SpaceView();
    view.set(true);
    view.update(GLIDE_SECONDS * 0.5);
    const middle = view.amount;
    view.set(false);
    view.update(GLIDE_SECONDS * 0.25);
    expect(view.amount).toBeLessThan(middle);
    expect(view.amount).toBeGreaterThan(0);
  });

  it('set() to where it already is changes nothing', () => {
    const view = new SpaceView(true);
    view.set(true);
    expect(view.moving).toBe(false);
    view.update(1);
    expect(view.amount).toBe(1);
  });

  it('keeps counting Earth round the Sun without ever wrapping', () => {
    const view = new SpaceView();
    const start = view.angle;
    view.update(ORBIT_SECONDS / 4);
    expect(view.angle - start).toBeCloseTo(Math.PI / 2, 6);
    for (let i = 0; i < 10; i++) view.update(ORBIT_SECONDS);
    expect(view.angle - start).toBeGreaterThan(Math.PI * 2 * 10);
  });

  it('ignores zero, negative and junk time steps', () => {
    const view = new SpaceView();
    view.set(true);
    const angle = view.angle;
    view.update(0);
    view.update(-1);
    view.update(Number.NaN);
    expect(view.amount).toBe(0);
    expect(view.angle).toBe(angle);
  });
});
