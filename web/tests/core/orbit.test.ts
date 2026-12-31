import { describe, expect, it } from 'vitest';
import { DRIFT_RATE, IDLE_DELAY, MAX_LAT, MAX_ZOOM, MIN_ZOOM, Orbit, wrapPi } from '../../src/core/orbit';

const settle = (orbit: Orbit, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) orbit.update(dt);
};

describe('Orbit position', () => {
  it('looks at lon 0 / lat 0 from +z and north from +y', () => {
    const o = new Orbit(0, 0);
    o.setAspect(1);
    const [x, y, z] = o.position();
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
    expect(z).toBeCloseTo(o.distance);
    const north = new Orbit(0, 89);
    const [, ny] = north.position();
    expect(ny).toBeGreaterThan(0.99 * north.distance);
    const east = new Orbit(90, 0);
    expect(east.position()[0]).toBeCloseTo(east.distance);
  });

  it('keeps a constant distance wherever it points', () => {
    const o = new Orbit(123, -40);
    expect(Math.hypot(...o.position())).toBeCloseTo(o.distance, 6);
  });

  it('stands further back for narrow (portrait) screens', () => {
    const wide = new Orbit();
    wide.setAspect(16 / 9);
    const tall = new Orbit();
    tall.setAspect(9 / 16);
    expect(tall.distance).toBeGreaterThan(wide.distance);
    const odd = new Orbit();
    odd.setAspect(Number.NaN);
    odd.setAspect(0);
    expect(Number.isFinite(odd.distance)).toBe(true);
  });
});

describe('Orbit dragging and zooming', () => {
  it('turns the globe with the pointer, and ignores moves when not dragging', () => {
    const o = new Orbit(0, 0);
    o.drag(100, 0, 0.016);
    expect(o.lon).toBe(0);
    o.beginDrag();
    expect(o.isDragging).toBe(true);
    o.drag(100, 50, 0.016);
    expect(o.lon).toBeLessThan(0); // dragging right pulls the surface right, so the camera turns left
    expect(o.lat).toBeGreaterThan(0);
    o.endDrag();
    expect(o.isDragging).toBe(false);
  });

  it('never goes past the poles', () => {
    const o = new Orbit(0, 0);
    o.beginDrag();
    o.drag(0, 1e6, 0.016);
    expect(o.lat).toBe(MAX_LAT);
    o.drag(0, -1e7, 0.016);
    expect(o.lat).toBe(-MAX_LAT);
  });

  it('keeps coasting after release and then stops', () => {
    const o = new Orbit(0, 0);
    o.setAutoRotate(false);
    o.beginDrag();
    for (let i = 0; i < 5; i++) o.drag(20, 0, 0.016);
    o.endDrag();
    const released = o.lon;
    settle(o, 0.5);
    const coasted = o.lon;
    expect(coasted).toBeLessThan(released);
    settle(o, 10);
    const rest = o.lon;
    settle(o, 1);
    expect(o.lon).toBe(rest);
  });

  it('a drag with no time passed does not invent velocity', () => {
    const o = new Orbit(0, 0);
    o.setAutoRotate(false);
    o.beginDrag();
    o.drag(30, 0, 0);
    o.endDrag();
    const lon = o.lon;
    settle(o, 1);
    expect(o.lon).toBe(lon);
  });

  it('zooms within limits and ignores junk', () => {
    const o = new Orbit();
    o.zoomBy(0.001);
    o.update(5);
    expect(o.zoom).toBe(MIN_ZOOM);
    o.zoomBy(1e6);
    o.update(5);
    expect(o.zoom).toBe(MAX_ZOOM);
    o.zoomBy(0);
    o.zoomBy(-2);
    o.zoomBy(Number.NaN);
    o.zoomBy(Infinity);
    o.update(5);
    expect(o.zoom).toBe(MAX_ZOOM);
  });
});

describe('Orbit drifting and following', () => {
  it('stays put at first, then drifts slowly once left alone', () => {
    const o = new Orbit(0, 0);
    settle(o, IDLE_DELAY - 0.5);
    expect(o.lon).toBe(0);
    settle(o, 3);
    expect(o.lon).toBeGreaterThan(0);
    expect(o.lon).toBeLessThan(DRIFT_RATE * 4);
  });

  it('does not move on its own when auto-rotate is off', () => {
    const o = new Orbit(0, 0);
    o.setAutoRotate(false);
    o.setFocus({ lon: 2, lat: 0.5 });
    settle(o, 20);
    expect(o.lon).toBe(0);
    expect(o.lat).toBe(0);
  });

  it('eases toward the focus by the short way round', () => {
    const o = new Orbit(0, 0);
    o.setFocus({ lon: Math.PI * 1.9, lat: 0.4 });
    settle(o, 30);
    expect(Math.cos(o.lon)).toBeGreaterThan(Math.cos(Math.PI * 0.1) - 1e-3);
    expect(wrapPi(o.lon - Math.PI * 1.9)).toBeCloseTo(0, 2);
    expect(o.lat).toBeCloseTo(0.4, 2);
  });

  it('follows faster when asked to, and can be told to start right away', () => {
    const slow = new Orbit(0, 0);
    slow.setFocus({ lon: 1, lat: 0 });
    slow.followNow();
    slow.setFollowRate(0.2);
    settle(slow, 1);
    const fast = new Orbit(0, 0);
    fast.setFocus({ lon: 1, lat: 0 });
    fast.followNow();
    fast.setFollowRate(5);
    settle(fast, 1);
    expect(fast.lon).toBeGreaterThan(slow.lon);
    expect(slow.lon).toBeGreaterThan(0);
    const negative = new Orbit();
    negative.setFollowRate(-3);
    negative.setFocus({ lon: 1, lat: 0 });
    negative.followNow();
    const before = negative.lon;
    settle(negative, 1);
    expect(negative.lon).toBe(before);
  });

  it('does not follow while the user is dragging, and followNow does not interrupt a drag', () => {
    const o = new Orbit(0, 0);
    o.setFocus({ lon: 1, lat: 0 });
    o.beginDrag();
    o.followNow();
    expect(o.update(1)).toBe(false);
    expect(o.lon).toBe(0);
  });

  it('can be snapped straight to a view, clearing any coasting', () => {
    const o = new Orbit(0, 0);
    o.setAutoRotate(false);
    o.beginDrag();
    o.drag(50, 0, 0.016);
    o.endDrag();
    o.snapTo(1, 5);
    expect(o.lon).toBe(1);
    expect(o.lat).toBe(MAX_LAT);
    settle(o, 1);
    expect(o.lon).toBe(1);
  });

  it('reports whether the view moved, and ignores a zero time step', () => {
    const o = new Orbit(0, 0);
    expect(o.update(0)).toBe(false);
    expect(o.update(0.1)).toBe(false);
    o.setFocus({ lon: 1, lat: 0 });
    o.followNow();
    expect(o.update(0.1)).toBe(true);
  });
});

describe('wrapPi', () => {
  it.each([
    [0, 0],
    [Math.PI * 1.5, -Math.PI / 2],
    [-Math.PI * 1.5, Math.PI / 2],
    [Math.PI * 7, Math.PI],
    [-Math.PI, Math.PI],
  ])('%s', (input, expected) => {
    expect(wrapPi(input)).toBeCloseTo(expected, 10);
  });
});

describe('Orbit dragging follows the finger', () => {
  const FOV = Math.tan((35 * Math.PI) / 360);
  const pixelAngle = (o: Orbit, height: number) => (2 * (o.distance - 1) * FOV) / height;

  it('turns by the angle one pixel covers on the surface', () => {
    const o = new Orbit(0, 0);
    o.setAspect(1);
    o.setViewport(900);
    o.beginDrag();
    o.drag(10, 0, 0.016);
    expect(o.lon).toBeCloseTo(-10 * pixelAngle(o, 900), 10);
    o.drag(0, 10, 0.016);
    expect(o.lat).toBeCloseTo(10 * pixelAngle(o, 900), 10);
  });

  it('turns less per pixel on a taller view, and when closer in', () => {
    const turn = (height: number, zoom = 1) => {
      const o = new Orbit(0, 0);
      o.setAspect(1);
      o.setViewport(height);
      o.zoomBy(zoom);
      o.update(5);
      o.beginDrag();
      o.drag(100, 0, 0.016);
      return Math.abs(o.lon);
    };
    expect(turn(1200)).toBeLessThan(turn(600));
    expect(turn(800, 0.6)).toBeLessThan(turn(800, 1));
  });

  it('scales drag sensibly for a large orbited radius such as the solar system', () => {
    const o = new Orbit(0, 0);
    o.setFit(88);
    o.setSurfaceRadius(30);
    o.setViewport(800);
    o.beginDrag();
    o.drag(100, 0, 0.016);
    expect(Math.abs(o.lon)).toBeLessThan(0.25);
    expect(Math.abs(o.lon)).toBeGreaterThan(0.05);
    for (const junk of [0, -1, Number.NaN, Infinity]) o.setSurfaceRadius(junk);
    const before = o.lon;
    o.drag(100, 0, 0.016);
    expect(Math.abs(o.lon - before)).toBeCloseTo(Math.abs(before), 12);
  });

  it('ignores a view height that makes no sense', () => {
    const o = new Orbit(0, 0);
    o.setViewport(800);
    o.beginDrag();
    o.drag(10, 0, 0.016);
    const expected = o.lon;
    const p = new Orbit(0, 0);
    p.setViewport(800);
    for (const junk of [0, -5, Number.NaN, Infinity]) p.setViewport(junk);
    p.beginDrag();
    p.drag(10, 0, 0.016);
    expect(p.lon).toBeCloseTo(expected, 12);
  });

  it('turns further sideways near the poles, but not without limit', () => {
    const sideways = (latDeg: number) => {
      const o = new Orbit(0, latDeg);
      o.beginDrag();
      const before = o.lon;
      o.drag(50, 0, 0.016);
      return Math.abs(o.lon - before);
    };
    expect(sideways(60)).toBeCloseTo(sideways(0) / Math.cos((60 * Math.PI) / 180), 8);
    // At 85 degrees cos is 0.087: the factor is held at 1 / 0.25.
    expect(sideways(85)).toBeCloseTo(sideways(0) / 0.25, 8);
    expect(sideways(-85)).toBeCloseTo(sideways(85), 12);
  });
});

describe('Orbit zoom easing', () => {
  it('moves toward the new zoom a little each frame without overshooting', () => {
    const o = new Orbit();
    o.setAutoRotate(false);
    o.zoomBy(0.5);
    expect(o.zoom).toBe(1); // nothing yet: it eases
    let last = o.zoom;
    for (let i = 0; i < 40; i++) {
      expect(o.update(1 / 60)).toBe(true);
      expect(o.zoom).toBeLessThan(last);
      expect(o.zoom).toBeGreaterThan(0.5);
      last = o.zoom;
    }
    for (let i = 0; i < 200; i++) o.update(1 / 60);
    expect(o.zoom).toBe(0.5);
  });

  it('settles exactly and then reports no movement', () => {
    const o = new Orbit();
    o.setAutoRotate(false);
    o.zoomBy(0.8);
    o.update(5);
    expect(o.zoom).toBe(0.8);
    expect(o.update(1 / 60)).toBe(false);
  });

  it('keeps easing while a finger is down', () => {
    const o = new Orbit();
    o.beginDrag();
    o.zoomBy(0.7);
    expect(o.update(1)).toBe(true);
    expect(o.zoom).toBeLessThan(0.8);
    expect(o.isDragging).toBe(true);
  });

  it('changes the distance as it eases', () => {
    const o = new Orbit();
    o.setAspect(1);
    const far = o.distance;
    o.zoomBy(0.5);
    o.update(5);
    expect(o.distance).toBeCloseTo(far * 0.5, 8);
  });
});

describe('Orbit kick, fit and limits', () => {
  it('a push (arrow key) sets the view turning and it slows to a stop', () => {
    const o = new Orbit(0, 0);
    o.kick(1, 0.5);
    const lon0 = o.lon;
    settle(o, 0.3);
    expect(o.lon).toBeGreaterThan(lon0);
    expect(o.lat).toBeGreaterThan(0);
    settle(o, 5);
    const rest = o.lon;
    settle(o, 0.2);
    // Only the drift is left, which starts after the idle delay; it is far smaller than the push was.
    expect(Math.abs(o.lon - rest)).toBeLessThan(0.01);
  });

  it('pushes add up', () => {
    const o = new Orbit(0, 0);
    o.kick(1, 0);
    o.kick(1, 0);
    o.update(0.1);
    const double = o.lon;
    const single = new Orbit(0, 0);
    single.kick(1, 0);
    single.update(0.1);
    expect(double).toBeCloseTo(single.lon * 2, 10);
  });

  it('can be given a fixed distance, and ignores nonsense', () => {
    const o = new Orbit();
    o.setAspect(1);
    o.setFit(60);
    expect(o.distance).toBe(60);
    o.zoomBy(0.5);
    o.update(5);
    expect(o.distance).toBe(30);
    for (const junk of [0, -3, Number.NaN, Infinity]) o.setFit(junk);
    expect(o.distance).toBe(30);
    expect(Math.hypot(...o.position())).toBeCloseTo(30, 6);
  });

  describe('overscroll', () => {
    const push = (o: Orbit, factor: number, times: number) => {
      for (let i = 0; i < times; i++) o.zoomBy(factor);
    };
    // Ten steps of 5% add up to just over the threshold.
    const STEPS = 10;

    const listening = (start: number) => {
      const o = new Orbit();
      const calls: number[] = [];
      o.onLimit = (d) => calls.push(d);
      o.zoomBy(start); // exactly the end of the range: arriving is not pushing past it
      return { o, calls };
    };

    it('zooming out past the end eventually asks for the next view out', () => {
      const { o, calls } = listening(MAX_ZOOM);
      expect(calls).toEqual([]);
      push(o, 1.05, STEPS / 2);
      expect(calls).toEqual([]); // not enough yet
      push(o, 1.05, STEPS / 2);
      expect(calls).toEqual([1]);
    });

    it('zooming in past the end asks for the view in', () => {
      const { o, calls } = listening(MIN_ZOOM);
      push(o, 0.95, STEPS / 2);
      expect(calls).toEqual([]);
      push(o, 0.95, STEPS / 2);
      expect(calls).toEqual([-1]);
    });

    it('only the part past the end counts: a flick that lands a little past it does not switch views', () => {
      const { o, calls } = listening(MAX_ZOOM);
      o.zoomBy(1.2);
      expect(calls).toEqual([]);
      o.update(5);
      expect(o.zoom).toBe(MAX_ZOOM);
    });

    it('starts again after it has fired', () => {
      const { o, calls } = listening(MAX_ZOOM);
      push(o, 1.05, STEPS);
      expect(calls).toHaveLength(1);
      push(o, 1.05, STEPS - 1);
      expect(calls).toHaveLength(1);
      push(o, 1.05, 1);
      expect(calls).toHaveLength(2);
    });

    it('a zoom that comes back inside the range forgets the push', () => {
      const { o, calls } = listening(MAX_ZOOM);
      push(o, 1.05, STEPS - 1);
      o.zoomBy(0.9); // back inside the range
      push(o, 1.05, STEPS - 1);
      expect(calls).toEqual([]);
    });

    it('does nothing when nobody is listening', () => {
      const o = new Orbit();
      o.zoomBy(MAX_ZOOM);
      expect(() => push(o, 1.5, 20)).not.toThrow();
      o.update(5);
      expect(o.zoom).toBe(MAX_ZOOM);
    });
  });
});
