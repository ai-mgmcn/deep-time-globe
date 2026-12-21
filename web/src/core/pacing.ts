import type { DriftData } from '../data/format';
import type { HistoryEvent } from '../content/events';

export type Speed = 'calm' | 'normal' | 'fast';

/** Seconds the animation takes to cover 500 million years. */
export const SECONDS_PER_500_MA: Record<Speed, number> = { calm: 90, normal: 45, fast: 20 };

export const MIN_DURATION = 8;
export const MAX_DURATION = 240;
/** Seconds spent speeding up at the start and slowing down at the end. */
export const RAMP_SECONDS = 1.5;

/** 0 = pure uniform time, 1 = pure uniform on-screen motion. */
const VISUAL_BLEND = 0.6;
const FLOOR = 0.2;
const EVENT_SLOWDOWN = 1.5;
const EVENT_SIGMA = 8;

export function journeyDuration(startAge: number, speed: Speed): number {
  const seconds = (startAge / 500) * SECONDS_PER_500_MA[speed];
  return Math.min(Math.max(seconds, MIN_DURATION), MAX_DURATION);
}

/** Angle (radians) between two unit quaternions. */
function quatAngle(a: Float32Array, ai: number, b: Float32Array, bi: number): number {
  const dot = Math.abs(
    (a[ai] as number) * (b[bi] as number) +
      (a[ai + 1] as number) * (b[bi + 1] as number) +
      (a[ai + 2] as number) * (b[bi + 2] as number) +
      (a[ai + 3] as number) * (b[bi + 3] as number),
  );
  return 2 * Math.acos(Math.min(1, dot));
}

/**
 * How much of the land moves between each pair of baked time steps, weighted by
 * how much land each plate carries. Plates that pop in or out of existence are
 * ignored, because they jump rather than move.
 */
export function motionPerStep(data: DriftData): Float64Array {
  const weights = new Float64Array(data.plateCount);
  for (let i = 0; i < data.land.plate.length; i++) weights[data.land.plate[i] as number]! += 1;
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  const stride = data.plateCount * 4;
  const out = new Float64Array(Math.max(data.timeCount - 1, 0));
  for (let t = 0; t < out.length; t++) {
    let sum = 0;
    for (let p = 0; p < data.plateCount; p++) {
      const angle = quatAngle(data.quats, t * stride + p * 4, data.quats, (t + 1) * stride + p * 4);
      if (angle < 0.6) sum += ((weights[p] as number) / total) * angle;
    }
    out[t] = sum;
  }
  return out;
}

/**
 * Turns the time steps into "how long to linger" weights: busy periods get more
 * screen time so the motion looks steady, and notable events get a little extra.
 */
export function stepWeights(motion: Float64Array, step: number, events: readonly HistoryEvent[]): Float64Array {
  const mean = motion.length ? motion.reduce((s, m) => s + m, 0) / motion.length : 0;
  const weights = new Float64Array(motion.length);
  for (let i = 0; i < motion.length; i++) {
    const visual = mean > 0 ? (motion[i] as number) / mean : 1;
    let w = 1 - VISUAL_BLEND + VISUAL_BLEND * visual;
    const middle = (i + 0.5) * step;
    for (const event of events) {
      if (!event.slow) continue;
      const d = (middle - event.age) / EVENT_SIGMA;
      w *= 1 + EVENT_SLOWDOWN * Math.exp(-0.5 * d * d);
    }
    weights[i] = Math.max(w, FLOOR);
  }
  return weights;
}

/** A trapezoid velocity profile: progress (0..1) after `elapsed` seconds of a `duration` second trip. */
export function easedProgress(elapsed: number, duration: number): number {
  if (duration <= 0) return 1;
  if (elapsed <= 0) return 0;
  if (elapsed >= duration) return 1;
  const ramp = Math.min(RAMP_SECONDS, duration / 4);
  const cruise = 1 / (duration - ramp);
  if (elapsed < ramp) return (cruise * elapsed * elapsed) / (2 * ramp);
  if (elapsed > duration - ramp) {
    const left = duration - elapsed;
    return 1 - (cruise * left * left) / (2 * ramp);
  }
  return cruise * (ramp / 2 + (elapsed - ramp));
}

/** A planned trip from `startAge` to today. */
export class Journey {
  readonly startAge: number;
  readonly duration: number;
  /** cumulative[i] = weighted time from startAge down to the i-th grid age (descending). */
  private readonly ages: Float64Array;
  private readonly cumulative: Float64Array;

  constructor(startAge: number, duration: number, step: number, weights: Float64Array) {
    this.startAge = startAge;
    this.duration = duration;
    // Grid of ages from startAge down to 0, aligned to the baked steps.
    const ages: number[] = [startAge];
    let next = Math.floor((startAge - 1e-9) / step) * step;
    while (next > 0) {
      ages.push(next);
      next -= step;
    }
    if (ages[ages.length - 1] !== 0) ages.push(0);
    this.ages = Float64Array.from(ages);
    this.cumulative = new Float64Array(this.ages.length);
    for (let i = 1; i < this.ages.length; i++) {
      const hi = this.ages[i - 1] as number;
      const lo = this.ages[i] as number;
      const index = Math.min(Math.floor((lo + hi) / 2 / step), weights.length - 1);
      const weight = weights.length ? (weights[Math.max(index, 0)] as number) : 1;
      this.cumulative[i] = (this.cumulative[i - 1] as number) + weight * ((hi - lo) / step);
    }
  }

  /** Age (million years ago) after `elapsed` seconds. */
  ageAt(elapsed: number): number {
    const total = this.cumulative[this.cumulative.length - 1] as number;
    if (total <= 0) return 0;
    const target = easedProgress(elapsed, this.duration) * total;
    // Binary search for the segment that contains `target`.
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((this.cumulative[mid] as number) <= target) lo = mid;
      else hi = mid;
    }
    const c0 = this.cumulative[lo] as number;
    const c1 = this.cumulative[hi] as number;
    const f = c1 > c0 ? (target - c0) / (c1 - c0) : 0;
    const a0 = this.ages[lo] as number;
    const a1 = this.ages[hi] as number;
    return Math.max(0, a0 + (a1 - a0) * f);
  }
}
