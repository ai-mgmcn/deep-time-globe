import type { Lifecycle } from '../core/lifecycle';
import type { Orbit } from '../core/orbit';

const TAP_SLOP = 8;
const TAP_MAX_MS = 350;
/** Radians per second given to the view by one arrow-key press. */
const KEY_TURN = 0.9;

/**
 * Mouse, touch and pen control of the globe: one finger turns it, two fingers
 * or the wheel zoom, a quick tap picks. Every listener is removed through `lifecycle`.
 */
export function attachPointerControls(
  canvas: HTMLElement,
  target: Orbit | (() => Orbit),
  lifecycle: Lifecycle,
  /** Called for a quick tap or click that did not turn the globe, with the position on screen. */
  onTap?: (clientX: number, clientY: number) => void,
): void {
  // The orbit can change (close view or wide view); look it up each time it is needed.
  const current = (): Orbit => (typeof target === 'function' ? target() : target);
  const pointers = new Map<number, { x: number; y: number }>();
  let lastTime = 0;
  let pinchDistance = 0;
  // A tap is a short press that barely moved: it picks something instead of turning the globe.
  let tap: { x: number; y: number; time: number; moved: number } | null = null;

  const pinchSpan = (): number => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  lifecycle.listen(canvas, 'pointerdown', (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture?.(event.pointerId);
    lastTime = event.timeStamp;
    if (pointers.size === 1) {
      current().beginDrag();
      tap = { x: event.clientX, y: event.clientY, time: event.timeStamp, moved: 0 };
    } else {
      tap = null;
    }
    if (pointers.size === 2) pinchDistance = pinchSpan();
  });

  lifecycle.listen(canvas, 'pointermove', (event: PointerEvent) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    previous.x = event.clientX;
    previous.y = event.clientY;
    if (tap) tap.moved += Math.hypot(dx, dy);
    if (pointers.size === 1) {
      const dt = Math.max((event.timeStamp - lastTime) / 1000, 1 / 240);
      current().drag(dx, dy, dt);
    } else if (pointers.size === 2) {
      const span = pinchSpan();
      if (pinchDistance > 0 && span > 0) current().zoomBy(pinchDistance / span);
      pinchDistance = span;
    }
    lastTime = event.timeStamp;
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (tap && event.type === 'pointerup' && tap.moved < TAP_SLOP && event.timeStamp - tap.time < TAP_MAX_MS) {
      onTap?.(tap.x, tap.y);
    }
    tap = null;
    if (pointers.size === 0) current().endDrag();
    else if (pointers.size === 1) pinchDistance = 0;
  };
  lifecycle.listen(canvas, 'pointerup', release);
  lifecycle.listen(canvas, 'pointercancel', release);
  lifecycle.listen(canvas, 'lostpointercapture', release);

  lifecycle.listen(
    canvas,
    'wheel',
    (event: WheelEvent) => {
      event.preventDefault();
      // Mice report lines or pixels; a trackpad pinch arrives as small ctrl+wheel steps and needs more weight.
      const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1;
      const speed = event.ctrlKey ? 0.01 : 0.0012;
      current().zoomBy(Math.exp(event.deltaY * unit * speed));
    },
    { passive: false },
  );

  // The arrow keys turn the globe and + / - zoom, once the globe has been focused (Tab or click).
  lifecycle.listen(canvas, 'keydown', (event: KeyboardEvent) => {
    const step = KEY_TURN;
    switch (event.key) {
      case 'ArrowLeft': current().kick(-step, 0); break;
      case 'ArrowRight': current().kick(step, 0); break;
      case 'ArrowUp': current().kick(0, step); break;
      case 'ArrowDown': current().kick(0, -step); break;
      case '+':
      case '=': current().zoomBy(1 / 1.25); break;
      case '-':
      case '_': current().zoomBy(1.25); break;
      default: return;
    }
    event.preventDefault();
  });

  // Whatever is still held when we are torn down must not leave the orbit stuck in a drag.
  lifecycle.add(() => {
    pointers.clear();
    current().endDrag();
  });
}
