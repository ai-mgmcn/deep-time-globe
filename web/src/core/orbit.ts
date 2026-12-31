/** The camera orbit around the globe: drag to turn, wheel/pinch to zoom, slow drift when left alone. */

export const MAX_LAT = (85 * Math.PI) / 180;
export const MIN_ZOOM = 0.45;
export const MAX_ZOOM = 1.35;
/** Seconds without touching the globe before it starts to drift. */
export const IDLE_DELAY = 2.5;
/** Drift speed in radians per second (about 1.2 degrees). */
export const DRIFT_RATE = (1.2 * Math.PI) / 180;
const INERTIA_DECAY = 3.0;
const FOV_DEGREES = 35;
/** How quickly the zoom settles, per second. */
const ZOOM_EASE = 11;
/** Near the poles a sideways drag must turn further, but not without limit. */
const MIN_LAT_COS = 0.25;
/** How much extra zooming past the end (as a log of the zoom factor) switches views. */
const LIMIT_PUSH = 0.45;

export type Vec3 = [number, number, number];

export class Orbit {
  lon: number;
  lat: number;
  /** The zoom being shown. It eases toward `zoomTarget`, so wheel and pinch feel smooth. */
  zoom = 1;
  private zoomTarget = 1;
  private viewHeight = 800;
  private fit = 3.6;
  private velLon = 0;
  private velLat = 0;
  private dragging = false;
  private idle = 0;
  private autoRotate = true;
  private focus: { lon: number; lat: number } | null = null;
  private followRate = 0.8;
  private fitOverride: number | null = null;
  private surfaceRadius = 1;
  private push = 0;
  /** Called when the person keeps zooming past either end: 1 = further out, -1 = further in. */
  onLimit: ((direction: 1 | -1) => void) | null = null;

  constructor(lonDeg = 20, latDeg = 15) {
    this.lon = (lonDeg * Math.PI) / 180;
    this.lat = (latDeg * Math.PI) / 180;
  }

  get distance(): number {
    return (this.fitOverride ?? this.fit) * this.zoom;
  }

  /** Use a fixed distance for zoom 1 instead of fitting the globe to the view. */
  setFit(distance: number): void {
    if (distance > 0 && Number.isFinite(distance)) this.fitOverride = distance;
  }

  /** Radius of the subject being orbited, so dragging feels natural at large distances (e.g. solar system). */
  setSurfaceRadius(radius: number): void {
    if (radius > 0 && Number.isFinite(radius)) this.surfaceRadius = radius;
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  /** Distance at which the whole globe just fits the shorter side of the view. */
  setAspect(aspect: number): void {
    const vfov = (FOV_DEGREES * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1));
    const limiting = Math.min(vfov, hfov);
    // Leave room for the text and controls; on tall phone screens there is more to spare.
    const margin = hfov < vfov ? 1.3 : 1.6;
    this.fit = (1 / Math.sin(limiting / 2)) * margin;
  }

  /** Height of the view in pixels, so dragging can follow the finger exactly. */
  setViewport(heightPx: number): void {
    if (Number.isFinite(heightPx) && heightPx > 0) this.viewHeight = heightPx;
  }

  /** When false the view never moves on its own (no drift, no following). */
  setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
  }

  /** Where the camera should drift to when left alone, or null to just keep turning slowly. */
  setFocus(focus: { lon: number; lat: number } | null): void {
    this.focus = focus;
  }

  /** How quickly the view eases toward the focus, per second. */
  setFollowRate(rate: number): void {
    this.followRate = Math.max(rate, 0);
  }

  /** Jump straight to a view. */
  snapTo(lon: number, lat: number): void {
    this.lon = lon;
    this.lat = clamp(lat, -MAX_LAT, MAX_LAT);
    this.velLon = 0;
    this.velLat = 0;
  }

  /** Let the view start following the focus right away instead of waiting out the idle delay. */
  followNow(): void {
    if (!this.dragging) this.idle = IDLE_DELAY;
  }

  beginDrag(): void {
    this.dragging = true;
    this.velLon = 0;
    this.velLat = 0;
    this.idle = 0;
  }

  /** Turn the globe by a pointer movement in pixels. */
  drag(dx: number, dy: number, dt: number): void {
    if (!this.dragging) return;
    // One pixel of dragging turns the globe by the angle one pixel covers on its surface,
    // so the land under the finger stays under the finger.
    const span = Math.max(this.distance - this.surfaceRadius, 0.1 * this.surfaceRadius);
    const rate = (2 * span * Math.tan((FOV_DEGREES * Math.PI) / 360)) / (this.surfaceRadius * this.viewHeight);
    const dLon = (-dx * rate) / Math.max(Math.cos(this.lat), MIN_LAT_COS);
    const dLat = dy * rate;
    this.lon += dLon;
    this.lat = clamp(this.lat + dLat, -MAX_LAT, MAX_LAT);
    if (dt > 0) {
      // Smooth the release velocity so a single jittery frame does not fling the globe.
      this.velLon = 0.6 * this.velLon + 0.4 * (dLon / dt);
      this.velLat = 0.6 * this.velLat + 0.4 * (dLat / dt);
    }
    this.idle = 0;
  }

  endDrag(): void {
    this.dragging = false;
    this.idle = 0;
  }

  zoomBy(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const wanted = this.zoomTarget * factor;
    this.zoomTarget = clamp(wanted, MIN_ZOOM, MAX_ZOOM);
    this.idle = 0;
    // Pushing on past the end of the range builds up; enough of it hands over to the other view.
    if (wanted !== this.zoomTarget) {
      this.push += Math.log(wanted / this.zoomTarget); // only the part beyond the end counts
      if (Math.abs(this.push) >= LIMIT_PUSH) {
        const direction = this.push > 0 ? 1 : -1;
        this.push = 0;
        this.onLimit?.(direction);
      }
    } else {
      this.push = 0;
    }
  }

  /** Give the view a push (radians per second), for the arrow keys. */
  kick(lonSpeed: number, latSpeed: number): void {
    this.velLon += lonSpeed;
    this.velLat += latSpeed;
    this.idle = 0;
  }

  /** Advance inertia and drift by `dt` seconds. Returns true if the view moved. */
  update(dt: number): boolean {
    if (!(dt > 0)) return false;
    const zoomBefore = this.zoom;
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-ZOOM_EASE * dt));
    if (Math.abs(this.zoom - this.zoomTarget) < 1e-4) this.zoom = this.zoomTarget;
    const zoomed = this.zoom !== zoomBefore;
    if (this.dragging) return zoomed;
    const before = this.lon * 1000003 + this.lat;
    if (Math.abs(this.velLon) > 1e-4 || Math.abs(this.velLat) > 1e-4) {
      this.lon += this.velLon * dt;
      this.lat = clamp(this.lat + this.velLat * dt, -MAX_LAT, MAX_LAT);
      const decay = Math.exp(-INERTIA_DECAY * dt);
      this.velLon *= decay;
      this.velLat *= decay;
    } else {
      this.velLon = 0;
      this.velLat = 0;
      this.idle += dt;
      if (this.autoRotate && this.idle >= IDLE_DELAY) {
        if (this.focus) {
          const blend = 1 - Math.exp(-this.followRate * dt);
          this.lon += wrapPi(this.focus.lon - this.lon) * blend;
          this.lat += (clamp(this.focus.lat, -MAX_LAT, MAX_LAT) - this.lat) * blend;
        } else {
          this.lon += DRIFT_RATE * dt;
        }
      }
    }
    return zoomed || this.lon * 1000003 + this.lat !== before;
  }

  position(): Vec3 {
    const d = this.distance;
    const cl = Math.cos(this.lat);
    return [d * cl * Math.sin(this.lon), d * Math.sin(this.lat), d * cl * Math.cos(this.lon)];
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Wrap an angle difference into (-pi, pi] so the view takes the short way round. */
export function wrapPi(angle: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((((angle + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}
