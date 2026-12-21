import { easedProgress, journeyDuration, type Journey, type Speed } from './pacing';

export type PlayerState = 'idle' | 'playing' | 'paused' | 'finished';

export interface PlayerSnapshot {
  state: PlayerState;
  /** Current age in million years ago. */
  age: number;
  startAge: number;
  speed: Speed;
  /** 0 at the start of the trip, 1 at the end. */
  progress: number;
}

export type PlannerFn = (startAge: number, duration: number) => Journey;

export interface PlayerOptions {
  startAge: number;
  speed: Speed;
  minStart: number;
  maxStart: number;
}

/** Longest single frame we will believe. A longer gap (tab was hidden) is treated as this long. */
export const MAX_FRAME = 0.1;

/** Finds the elapsed time at which the eased progress equals `progress` (it is monotonic). */
export function elapsedForProgress(progress: number, duration: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return duration;
  let lo = 0;
  let hi = duration;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (easedProgress(mid, duration) < progress) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The playback state machine. It owns no timers: the caller feeds it frame
 * times through tick(), which keeps it deterministic and easy to test.
 */
export class Player {
  private state: PlayerState = 'idle';
  private startAge: number;
  private speed: Speed;
  private age: number;
  private elapsed = 0;
  private journey: Journey;
  private duration: number;
  private listeners = new Set<(snapshot: PlayerSnapshot) => void>();
  private disposed = false;

  constructor(
    private readonly plan: PlannerFn,
    private readonly options: PlayerOptions,
  ) {
    this.startAge = this.clampStart(options.startAge);
    this.speed = options.speed;
    this.age = this.startAge;
    this.duration = journeyDuration(this.startAge, this.speed);
    this.journey = this.plan(this.startAge, this.duration);
  }

  snapshot(): PlayerSnapshot {
    return {
      state: this.state,
      age: this.age,
      startAge: this.startAge,
      speed: this.speed,
      progress: this.duration > 0 ? easedProgress(this.elapsed, this.duration) : 0,
    };
  }

  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Choose where the trip starts. Stops any trip in progress and shows that moment. */
  setStart(age: number): void {
    if (this.disposed) return;
    this.startAge = this.clampStart(age);
    this.resetTrip();
    this.state = 'idle';
    this.emit();
  }

  setSpeed(speed: Speed): void {
    if (this.disposed || speed === this.speed) return;
    this.speed = speed;
    const progress = this.duration > 0 ? easedProgress(this.elapsed, this.duration) : 0;
    this.duration = journeyDuration(this.startAge, speed);
    this.journey = this.plan(this.startAge, this.duration);
    // Keep the trip exactly where it is; only the pace changes.
    this.elapsed = elapsedForProgress(progress, this.duration);
    this.emit();
  }

  play(): void {
    if (this.disposed || this.state === 'playing') return;
    if (this.state === 'finished' || this.state === 'idle') this.resetTrip();
    this.state = 'playing';
    this.emit();
  }

  pause(): void {
    if (this.disposed || this.state !== 'playing') return;
    this.state = 'paused';
    this.emit();
  }

  toggle(): void {
    if (this.state === 'playing') this.pause();
    else this.play();
  }

  /** Advance by `dt` seconds of real time. Returns true if the age changed. */
  tick(dt: number): boolean {
    if (this.disposed || this.state !== 'playing' || !(dt > 0)) return false;
    this.elapsed += Math.min(dt, MAX_FRAME);
    if (this.elapsed >= this.duration) {
      this.elapsed = this.duration;
      this.age = 0;
      this.state = 'finished';
    } else {
      this.age = this.journey.ageAt(this.elapsed);
    }
    this.emit();
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  private clampStart(age: number): number {
    const { minStart, maxStart } = this.options;
    return Math.min(Math.max(Number.isFinite(age) ? age : minStart, minStart), maxStart);
  }

  private resetTrip(): void {
    this.elapsed = 0;
    this.age = this.startAge;
    this.duration = journeyDuration(this.startAge, this.speed);
    this.journey = this.plan(this.startAge, this.duration);
  }

  private emit(): void {
    const snapshot = this.snapshot();
    // Iterate over a copy: a listener may subscribe or unsubscribe while we notify.
    for (const listener of [...this.listeners]) listener(snapshot);
  }
}
