import { describe, expect, it, vi } from 'vitest';
import { Journey, journeyDuration } from '../../src/core/pacing';
import { MAX_FRAME, Player, elapsedForProgress, type PlayerSnapshot } from '../../src/core/player';

const flat = new Float64Array(300).fill(1);
const plan = (start: number, duration: number) => new Journey(start, duration, 5, flat);

function make(overrides: Partial<ConstructorParameters<typeof Player>[1]> = {}) {
  return new Player(plan, { startAge: 250, speed: 'normal', minStart: 10, maxStart: 1000, ...overrides });
}

/** Run frames of 1/60 s until `predicate` or a safety limit. */
function run(player: Player, seconds: number, dt = 1 / 60): void {
  for (let t = 0; t < seconds; t += dt) player.tick(dt);
}

describe('Player basics', () => {
  it('starts idle at the start age', () => {
    const p = make();
    expect(p.snapshot()).toEqual({ state: 'idle', age: 250, startAge: 250, speed: 'normal', progress: 0 });
  });

  it('clamps the start age and ignores junk', () => {
    expect(make({ startAge: 5 }).snapshot().startAge).toBe(10);
    expect(make({ startAge: 5000 }).snapshot().startAge).toBe(1000);
    const p = make();
    p.setStart(Number.NaN);
    expect(p.snapshot().startAge).toBe(10);
  });

  it('does not move until played', () => {
    const p = make();
    expect(p.tick(1)).toBe(false);
    expect(p.snapshot().age).toBe(250);
  });

  it('plays, ages go down, and it finishes at today', () => {
    const p = make();
    p.play();
    expect(p.snapshot().state).toBe('playing');
    let last = 250;
    const seen: PlayerSnapshot['state'][] = [];
    for (let i = 0; i < 60 * 40; i++) {
      p.tick(1 / 60);
      const s = p.snapshot();
      expect(s.age).toBeLessThanOrEqual(last + 1e-9);
      last = s.age;
      seen.push(s.state);
      if (s.state === 'finished') break;
    }
    expect(p.snapshot()).toMatchObject({ state: 'finished', age: 0, progress: 1 });
    expect(seen[0]).toBe('playing');
  });

  it('takes about as long as the speed promises', () => {
    const p = make({ startAge: 500 });
    p.play();
    let elapsed = 0;
    while (p.snapshot().state === 'playing') {
      p.tick(1 / 60);
      elapsed += 1 / 60;
    }
    expect(elapsed).toBeCloseTo(journeyDuration(500, 'normal'), 0);
  });

  it('pauses and resumes where it was', () => {
    const p = make();
    p.play();
    run(p, 3);
    p.pause();
    const paused = p.snapshot();
    expect(paused.state).toBe('paused');
    expect(p.tick(1)).toBe(false);
    expect(p.snapshot().age).toBe(paused.age);
    p.play();
    run(p, 1);
    expect(p.snapshot().age).toBeLessThan(paused.age);
  });

  it('toggle flips between playing and paused, and replays when finished', () => {
    const p = make({ startAge: 20 });
    p.toggle();
    expect(p.snapshot().state).toBe('playing');
    p.toggle();
    expect(p.snapshot().state).toBe('paused');
    p.toggle();
    run(p, 20);
    expect(p.snapshot().state).toBe('finished');
    p.toggle();
    expect(p.snapshot()).toMatchObject({ state: 'playing', age: 20, progress: 0 });
  });

  it('play while playing and pause while not playing do nothing', () => {
    const p = make();
    const listener = vi.fn();
    p.pause();
    p.subscribe(listener);
    p.pause();
    expect(listener).not.toHaveBeenCalled();
    p.play();
    p.play();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('picking a new start stops the trip and shows that moment', () => {
    const p = make();
    p.play();
    run(p, 2);
    p.setStart(700);
    expect(p.snapshot()).toMatchObject({ state: 'idle', age: 700, startAge: 700, progress: 0 });
    p.play();
    expect(p.snapshot().state).toBe('playing');
  });

  it('never advances by more than one believable frame', () => {
    const a = make();
    const b = make();
    a.play();
    b.play();
    a.tick(60); // the tab was hidden for a minute
    b.tick(MAX_FRAME);
    expect(a.snapshot().age).toBe(b.snapshot().age);
  });

  it('ignores zero, negative and NaN frame times', () => {
    const p = make();
    p.play();
    expect(p.tick(0)).toBe(false);
    expect(p.tick(-1)).toBe(false);
    expect(p.tick(Number.NaN)).toBe(false);
    expect(p.snapshot().progress).toBe(0);
  });
});

describe('Player speed changes', () => {
  it('keeps the trip exactly where it is and only changes the pace', () => {
    const p = make({ startAge: 500 });
    p.play();
    run(p, 10);
    const before = p.snapshot();
    p.setSpeed('fast');
    const after = p.snapshot();
    expect(after.speed).toBe('fast');
    expect(after.age).toBe(before.age);
    expect(after.progress).toBeCloseTo(before.progress, 6);
    // and now it is quicker
    const start = p.snapshot().age;
    run(p, 1);
    const fastStep = start - p.snapshot().age;
    const q = make({ startAge: 500 });
    q.play();
    run(q, 10);
    const slowStart = q.snapshot().age;
    run(q, 1);
    expect(fastStep).toBeGreaterThan(slowStart - q.snapshot().age);
  });

  it('works while idle, paused and finished, and ignores the same speed', () => {
    const p = make({ startAge: 20 });
    const listener = vi.fn();
    p.subscribe(listener);
    p.setSpeed('normal');
    expect(listener).not.toHaveBeenCalled();
    p.setSpeed('calm');
    expect(p.snapshot().speed).toBe('calm');
    p.play();
    run(p, 2);
    p.pause();
    p.setSpeed('fast');
    expect(p.snapshot().state).toBe('paused');
    p.play();
    run(p, 30);
    expect(p.snapshot().state).toBe('finished');
    p.setSpeed('calm');
    expect(p.snapshot()).toMatchObject({ state: 'finished', age: 0, progress: 1 });
  });
});

describe('elapsedForProgress', () => {
  it('inverts the easing', () => {
    expect(elapsedForProgress(0, 30)).toBe(0);
    expect(elapsedForProgress(1, 30)).toBe(30);
    expect(elapsedForProgress(-1, 30)).toBe(0);
    expect(elapsedForProgress(2, 30)).toBe(30);
    expect(elapsedForProgress(0.5, 30)).toBeCloseTo(15, 6);
  });
});

describe('Player subscriptions', () => {
  it('notifies on changes and stops after unsubscribe', () => {
    const p = make();
    const listener = vi.fn();
    const off = p.subscribe(listener);
    p.play();
    p.tick(0.05);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    p.pause();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('survives a listener that unsubscribes or subscribes while being notified', () => {
    const p = make();
    const seen: string[] = [];
    const late = vi.fn();
    let offSelf = () => {};
    offSelf = p.subscribe(() => {
      seen.push('first');
      offSelf();
      p.subscribe(late);
    });
    p.subscribe(() => seen.push('second'));
    p.play();
    expect(seen).toEqual(['first', 'second']);
    expect(late).not.toHaveBeenCalled(); // joined too late for this round
    p.pause();
    expect(late).toHaveBeenCalledOnce();
    expect(seen).toEqual(['first', 'second', 'second']);
  });

  it('is inert after dispose and never notifies again', () => {
    const p = make();
    const listener = vi.fn();
    p.subscribe(listener);
    p.dispose();
    p.play();
    p.setStart(100);
    p.setSpeed('fast');
    p.pause();
    expect(p.tick(1)).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(p.snapshot().state).toBe('idle');
    const off = p.subscribe(listener);
    off();
    expect(listener).not.toHaveBeenCalled();
  });

  it('handles a flood of interleaved commands without ever breaking its invariants', () => {
    const p = make();
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    const commands = [
      () => p.play(),
      () => p.pause(),
      () => p.toggle(),
      () => p.setSpeed('calm'),
      () => p.setSpeed('fast'),
      () => p.setSpeed('normal'),
      () => p.setStart(10 + (next() % 990)),
      () => p.tick((next() % 200) / 1000),
    ];
    for (let i = 0; i < 5000; i++) {
      commands[next() % commands.length]!();
      const s = p.snapshot();
      expect(s.age).toBeGreaterThanOrEqual(0);
      expect(s.age).toBeLessThanOrEqual(1000);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
      if (s.state === 'finished') expect(s.age).toBe(0);
      if (s.state === 'idle') expect(s.age).toBe(s.startAge);
    }
  });
});
