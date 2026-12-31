import { describe, expect, it, vi } from 'vitest';
import { Lifecycle } from '../../src/core/lifecycle';
import { Orbit } from '../../src/core/orbit';
import { attachPointerControls } from '../../src/ui/pointer';
import { trackListeners } from '../helpers';

function pointer(type: string, init: { id?: number; x?: number; y?: number; t?: number } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>;
  Object.defineProperties(event, {
    pointerId: { value: init.id ?? 1 },
    clientX: { value: init.x ?? 0 },
    clientY: { value: init.y ?? 0 },
    timeStamp: { value: init.t ?? 0 },
  });
  return event;
}

function setup() {
  const canvas = document.createElement('div');
  const orbit = new Orbit(0, 0);
  const life = new Lifecycle();
  attachPointerControls(canvas, orbit, life);
  return { canvas, orbit, life };
}

describe('pointer controls', () => {
  it('one pointer turns the globe', () => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(pointer('pointerdown', { x: 100, y: 100, t: 0 }));
    expect(orbit.isDragging).toBe(true);
    canvas.dispatchEvent(pointer('pointermove', { x: 140, y: 120, t: 16 }));
    expect(orbit.lon).toBeLessThan(0);
    expect(orbit.lat).toBeGreaterThan(0);
    canvas.dispatchEvent(pointer('pointerup'));
    expect(orbit.isDragging).toBe(false);
  });

  it('two pointers pinch to zoom, and going back to one pointer carries on dragging', () => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 100, y: 100 }));
    canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 200, y: 100 }));
    canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 300, y: 100 }));
    orbit.update(1);
    expect(orbit.zoom).toBeLessThan(1); // fingers apart: closer
    const lonBefore = orbit.lon;
    canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 250, y: 100 }));
    orbit.update(1);
    expect(orbit.zoom).toBeGreaterThan(0.45);
    expect(orbit.lon).toBe(lonBefore);
    canvas.dispatchEvent(pointer('pointerup', { id: 2 }));
    canvas.dispatchEvent(pointer('pointermove', { id: 1, x: 130, y: 100, t: 40 }));
    expect(orbit.lon).toBeLessThan(lonBefore);
    canvas.dispatchEvent(pointer('pointerup', { id: 1 }));
    expect(orbit.isDragging).toBe(false);
  });

  it('the wheel zooms and does not scroll the page', () => {
    const { canvas, orbit } = setup();
    const wheel = new WheelEvent('wheel', { deltaY: -200, cancelable: true });
    canvas.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    orbit.update(1);
    expect(orbit.zoom).toBeLessThan(1);
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 400, cancelable: true }));
    orbit.update(1);
    expect(orbit.zoom).toBeGreaterThan(0.7);
  });

  it('ignores right and middle mouse buttons', () => {
    const { canvas, orbit } = setup();
    for (const button of [1, 2]) {
      const ev = pointer('pointerdown', { x: 100, y: 100, t: 0 });
      Object.defineProperties(ev, { pointerType: { value: 'mouse' }, button: { value: button } });
      canvas.dispatchEvent(ev);
      expect(orbit.isDragging).toBe(false);
    }
    const left = pointer('pointerdown', { x: 100, y: 100, t: 0 });
    Object.defineProperties(left, { pointerType: { value: 'mouse' }, button: { value: 0 } });
    canvas.dispatchEvent(left);
    expect(orbit.isDragging).toBe(true);
  });

  it('ignores pointers it never saw go down, and releases of unknown pointers', () => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(pointer('pointermove', { id: 9, x: 50, y: 50 }));
    canvas.dispatchEvent(pointer('pointerup', { id: 9 }));
    expect(orbit.lon).toBe(0);
    expect(orbit.isDragging).toBe(false);
  });

  it('treats cancel and lost capture like a release', () => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(pointer('pointerdown', { id: 1 }));
    canvas.dispatchEvent(pointer('pointercancel', { id: 1 }));
    expect(orbit.isDragging).toBe(false);
    canvas.dispatchEvent(pointer('pointerdown', { id: 1 }));
    canvas.dispatchEvent(pointer('lostpointercapture', { id: 1 }));
    expect(orbit.isDragging).toBe(false);
  });

  it('captures the pointer when the browser supports it', () => {
    const { canvas } = setup();
    const captured: number[] = [];
    (canvas as unknown as { setPointerCapture: (id: number) => void }).setPointerCapture = (id) => captured.push(id);
    canvas.dispatchEvent(pointer('pointerdown', { id: 4 }));
    expect(captured).toEqual([4]);
  });

  it('a pinch with no distance does not blow up', () => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 10, y: 10 }));
    canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 10, y: 10 }));
    canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 10, y: 10 }));
    expect(orbit.zoom).toBe(1);
  });

  it('after dispose nothing reacts, and a drag in progress is ended', () => {
    const { canvas, orbit, life } = setup();
    canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 0, y: 0 }));
    life.dispose();
    expect(orbit.isDragging).toBe(false);
    canvas.dispatchEvent(pointer('pointermove', { id: 1, x: 80, y: 0, t: 16 }));
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -500 }));
    expect(orbit.lon).toBe(0);
    expect(orbit.zoom).toBe(1);
  });
});

const tap = (canvas: HTMLElement, at: { x: number; y: number }, down: number, up: number, id = 1) => {
  canvas.dispatchEvent(pointer('pointerdown', { id, x: at.x, y: at.y, t: down }));
  canvas.dispatchEvent(pointer('pointerup', { id, x: at.x, y: at.y, t: up }));
};

describe('tapping', () => {
  function withTap() {
    const canvas = document.createElement('div');
    const orbit = new Orbit(0, 0);
    const life = new Lifecycle();
    const onTap = vi.fn();
    attachPointerControls(canvas, orbit, life, onTap);
    return { canvas, orbit, life, onTap };
  }

  it('a quick press that barely moves is a tap, reported where it began', () => {
    const { canvas, onTap } = withTap();
    tap(canvas, { x: 120, y: 80 }, 0, 90);
    expect(onTap).toHaveBeenCalledExactlyOnceWith(120, 80);
  });

  it('a tap still counts after a tiny wobble', () => {
    const { canvas, onTap } = withTap();
    canvas.dispatchEvent(pointer('pointerdown', { x: 50, y: 50, t: 0 }));
    canvas.dispatchEvent(pointer('pointermove', { x: 53, y: 52, t: 20 }));
    canvas.dispatchEvent(pointer('pointerup', { x: 53, y: 52, t: 60 }));
    expect(onTap).toHaveBeenCalledExactlyOnceWith(50, 50);
  });

  it('two taps are two calls, and a tap does not zoom', () => {
    const { canvas, orbit, onTap } = withTap();
    tap(canvas, { x: 100, y: 100 }, 0, 40);
    tap(canvas, { x: 100, y: 100 }, 100, 140);
    expect(onTap).toHaveBeenCalledTimes(2);
    orbit.update(3);
    expect(orbit.zoom).toBe(1);
  });

  it('turning the globe is not a tap', () => {
    const { canvas, onTap } = withTap();
    canvas.dispatchEvent(pointer('pointerdown', { x: 300, y: 300, t: 0 }));
    canvas.dispatchEvent(pointer('pointermove', { x: 340, y: 300, t: 20 }));
    canvas.dispatchEvent(pointer('pointerup', { x: 340, y: 300, t: 40 }));
    expect(onTap).not.toHaveBeenCalled();
  });

  it('a long press is not a tap', () => {
    const { canvas, onTap } = withTap();
    tap(canvas, { x: 100, y: 100 }, 0, 600);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('a cancelled touch is not a tap', () => {
    const { canvas, orbit, onTap } = withTap();
    canvas.dispatchEvent(pointer('pointerdown', { x: 100, y: 100, t: 100 }));
    canvas.dispatchEvent(pointer('pointercancel', { x: 100, y: 100, t: 130 }));
    expect(onTap).not.toHaveBeenCalled();
    expect(orbit.isDragging).toBe(false);
  });

  it('two fingers are never a tap', () => {
    const { canvas, onTap } = withTap();
    canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 100, y: 100, t: 0 }));
    canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 140, y: 100, t: 5 }));
    canvas.dispatchEvent(pointer('pointerup', { id: 2, x: 140, y: 100, t: 20 }));
    canvas.dispatchEvent(pointer('pointerup', { id: 1, x: 100, y: 100, t: 30 }));
    expect(onTap).not.toHaveBeenCalled();
  });

  it('works when nobody listens for taps', () => {
    const { canvas } = setup();
    expect(() => tap(canvas, { x: 10, y: 10 }, 0, 30)).not.toThrow();
  });

  it('stops reporting taps after dispose', () => {
    const { canvas, life, onTap } = withTap();
    life.dispose();
    tap(canvas, { x: 10, y: 10 }, 0, 30);
    expect(onTap).not.toHaveBeenCalled();
  });
});

describe('choosing which orbit to steer', () => {
  it('asks for the orbit every time, so the view can change between events', () => {
    const close = new Orbit(0, 0);
    const wide = new Orbit(0, 0);
    let active = close;
    const canvas = document.createElement('div');
    attachPointerControls(canvas, () => active, new Lifecycle());
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, cancelable: true }));
    active = wide;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, cancelable: true }));
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, cancelable: true }));
    close.update(5);
    wide.update(5);
    expect(close.zoom).toBeCloseTo(Math.exp(-0.36), 3);
    expect(wide.zoom).toBeCloseTo(Math.exp(-0.72), 3);
  });

  it('lets go of whichever orbit is current when torn down', () => {
    const orbit = new Orbit(0, 0);
    const life = new Lifecycle();
    const canvas = document.createElement('div');
    attachPointerControls(canvas, () => orbit, life);
    canvas.dispatchEvent(pointer('pointerdown', { x: 5, y: 5 }));
    expect(orbit.isDragging).toBe(true);
    life.dispose();
    expect(orbit.isDragging).toBe(false);
  });
});

describe('wheel details', () => {
  const zoomAfter = (init: WheelEventInit) => {
    const { canvas, orbit } = setup();
    canvas.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...init }));
    orbit.update(5);
    return orbit.zoom;
  };

  it('a trackpad pinch (ctrl + wheel) counts for more than a plain wheel step', () => {
    const plain = zoomAfter({ deltaY: -50 });
    const pinch = zoomAfter({ deltaY: -50, ctrlKey: true });
    expect(plain).toBeCloseTo(Math.exp(-0.06), 3);
    expect(pinch).toBeCloseTo(Math.exp(-0.5), 3);
    expect(pinch).toBeLessThan(plain);
  });

  it('scales wheels that report lines or pages instead of pixels', () => {
    expect(zoomAfter({ deltaY: -1, deltaMode: 1 })).toBeCloseTo(Math.exp(-33 * 0.0012), 3);
    expect(zoomAfter({ deltaY: -1, deltaMode: 2 })).toBeCloseTo(Math.exp(-400 * 0.0012), 3);
  });
});

describe('keyboard', () => {
  const press = (canvas: HTMLElement, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    canvas.dispatchEvent(event);
    return event;
  };

  it('arrow keys turn the globe', () => {
    const { canvas, orbit } = setup();
    expect(press(canvas, 'ArrowLeft').defaultPrevented).toBe(true);
    orbit.update(0.1);
    expect(orbit.lon).toBeLessThan(0);
    const lon = orbit.lon;
    press(canvas, 'ArrowRight');
    press(canvas, 'ArrowRight');
    orbit.update(0.1);
    expect(orbit.lon).toBeGreaterThan(lon);
    press(canvas, 'ArrowUp');
    orbit.update(0.1);
    expect(orbit.lat).toBeGreaterThan(0);
    const lat = orbit.lat;
    press(canvas, 'ArrowDown');
    press(canvas, 'ArrowDown');
    orbit.update(0.1);
    expect(orbit.lat).toBeLessThan(lat);
  });

  it('plus and minus zoom in and out', () => {
    const { canvas, orbit } = setup();
    expect(press(canvas, '+').defaultPrevented).toBe(true);
    orbit.update(5);
    expect(orbit.zoom).toBeCloseTo(0.8, 3);
    press(canvas, '=');
    orbit.update(5);
    expect(orbit.zoom).toBeCloseTo(0.64, 3);
    press(canvas, '-');
    press(canvas, '_');
    orbit.update(5);
    expect(orbit.zoom).toBeCloseTo(1, 3);
  });

  it('leaves other keys alone', () => {
    const { canvas, orbit } = setup();
    expect(press(canvas, 'a').defaultPrevented).toBe(false);
    expect(press(canvas, 'Tab').defaultPrevented).toBe(false);
    orbit.update(0.1);
    expect(orbit.lon).toBe(0);
    expect(orbit.zoom).toBe(1);
  });
});

describe('pointer cleanup', () => {
  it('removes every listener it added', () => {
    const tracker = trackListeners();
    try {
      const canvas = document.createElement('div');
      document.body.append(canvas);
      const life = new Lifecycle();
      attachPointerControls(canvas, new Orbit(), life);
      expect(tracker.leakedOnConnected().length).toBeGreaterThan(0);
      life.dispose();
      expect(tracker.leakedOnConnected()).toEqual([]);
    } finally {
      tracker.restore();
      document.body.replaceChildren();
    }
  });
});
