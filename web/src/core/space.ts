/** Moving between the close view of Earth and the wide view of Earth circling the Sun. */

/** Seconds the glide between the two views takes. */
export const GLIDE_SECONDS = 2.8;
/** Seconds Earth takes to go once round the Sun in the wide view. A calm pace, not the real year. */
export const ORBIT_SECONDS = 120;

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export class SpaceView {
  private progress: number;
  private goal: 0 | 1;
  private orbitAngle = 0.6;

  /** @param startInSpace begin in the wide view (the opening glide in towards Earth starts from there) */
  constructor(startInSpace = false) {
    this.progress = startInSpace ? 1 : 0;
    this.goal = startInSpace ? 1 : 0;
  }

  /** 0 = close to Earth, 1 = the whole solar system; eased, so it can drive the camera directly. */
  get amount(): number {
    return smooth(this.progress);
  }

  /** How far Earth has gone round the Sun, in radians (it keeps counting up). */
  get angle(): number {
    return this.orbitAngle;
  }

  get inSpace(): boolean {
    return this.goal === 1;
  }

  get moving(): boolean {
    return this.progress !== this.goal;
  }

  set(inSpace: boolean): void {
    this.goal = inSpace ? 1 : 0;
  }

  toggle(): void {
    this.goal = this.goal === 1 ? 0 : 1;
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    this.orbitAngle += (dt * Math.PI * 2) / ORBIT_SECONDS; // never wrapped, so slower planets keep a steady pace
    const step = dt / GLIDE_SECONDS;
    if (this.goal > this.progress) this.progress = Math.min(this.progress + step, 1);
    else if (this.goal < this.progress) this.progress = Math.max(this.progress - step, 0);
  }
}
