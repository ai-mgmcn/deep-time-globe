import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_PINS, SelectionHighlight } from '../../src/render/selectionLayer';

const pinsOf = (h: SelectionHighlight) => h.objects[0] as THREE.Points;
const pinUniforms = (h: SelectionHighlight) => (pinsOf(h).material as THREE.ShaderMaterial).uniforms;
const pinPosition = (h: SelectionHighlight) => pinsOf(h).geometry.getAttribute('position') as THREE.BufferAttribute;
const drawCount = (h: SelectionHighlight) => pinsOf(h).geometry.drawRange.count;

/** Run the animation forward by `seconds` in small steps. */
function run(h: SelectionHighlight, seconds: number, step = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += step) h.tick(step);
}

describe('SelectionHighlight mask', () => {
  it('has one byte and one level per plate, all off to begin with', () => {
    const h = new SelectionHighlight(5);
    expect(h.mask).toHaveLength(5);
    expect(h.levels).toHaveLength(5);
    expect([...h.mask]).toEqual([0, 0, 0, 0, 0]);
    expect([...h.levels]).toEqual([0, 0, 0, 0, 0]);
    expect(h.tracking).toBe(false);
    expect(new SelectionHighlight(0).mask).toHaveLength(1);
  });

  it('marks exactly the plates it is given and replaces the previous ones', () => {
    const h = new SelectionHighlight(5);
    h.setTracked([1, 3]);
    expect([...h.mask]).toEqual([0, 1, 0, 1, 0]);
    expect(h.tracking).toBe(true);
    h.setTracked([4]);
    expect([...h.mask]).toEqual([0, 0, 0, 0, 1]);
  });

  it('ignores duplicates and plates that do not exist, and treats a list of only those as nothing', () => {
    const h = new SelectionHighlight(3);
    h.setTracked([-1, 3, 99, 1.5, Number.NaN, 2, 2]);
    expect([...h.mask]).toEqual([0, 0, 1]);
    h.setTracked([-1, 7, 0.5]);
    expect([...h.mask]).toEqual([0, 0, 0]);
    expect(h.tracking).toBe(false);
  });

  it('switches off with null or an empty list', () => {
    const h = new SelectionHighlight(2);
    h.setTracked([0]);
    h.setTracked(null);
    expect(h.tracking).toBe(false);
    h.setTracked([1]);
    h.setTracked([]);
    expect(h.tracking).toBe(false);
    expect([...h.mask]).toEqual([0, 0]);
  });
});

describe('SelectionHighlight fading', () => {
  it('lights each plate over about 0.7 seconds, independently of the others', () => {
    const h = new SelectionHighlight(3);
    h.setTracked([0]);
    h.tick(0.35);
    expect(h.levels[0]).toBeCloseTo(0.5, 5);
    run(h, 1);
    expect(h.levels[0]).toBe(1);
    // a second plate joins: the first stays fully lit, the new one starts from nothing
    h.setTracked([0, 2]);
    expect(h.levels[0]).toBe(1);
    expect(h.levels[2]).toBe(0);
    h.tick(0.35);
    expect(h.levels[0]).toBe(1);
    expect(h.levels[2]).toBeCloseTo(0.5, 5);
    expect(h.levels[1]).toBe(0);
  });

  it('fades a removed plate out again while the others stay', () => {
    const h = new SelectionHighlight(3);
    h.setTracked([0, 1]);
    run(h, 1);
    h.setTracked([1]);
    h.tick(0.35);
    expect(h.levels[0]).toBeCloseTo(0.5, 5);
    expect(h.levels[1]).toBe(1);
    run(h, 1);
    expect(h.levels[0]).toBe(0);
  });

  it('steps the rest of the map back while something is followed, and releases it afterwards', () => {
    const h = new SelectionHighlight(2);
    expect(h.dim).toBe(0);
    h.setTracked([0]);
    h.tick(0.25);
    expect(h.dim).toBeCloseTo(0.5, 5);
    run(h, 1);
    expect(h.dim).toBe(1);
    h.setTracked(null);
    h.tick(0.25);
    expect(h.dim).toBeCloseTo(0.5, 5);
    run(h, 1);
    expect(h.dim).toBe(0);
  });

  it('appear follows the most lit plate, eased', () => {
    const h = new SelectionHighlight(2);
    expect(h.appear).toBe(0);
    h.setTracked([0]);
    h.tick(0.35); // level 0.5
    expect(h.appear).toBeCloseTo(0.5, 5); // smoothstep(0.5) = 0.5
    h.tick(0.1); // level ~0.643
    const level = h.levels[0] as number;
    expect(h.appear).toBeCloseTo(level * level * (3 - 2 * level), 5);
    run(h, 1);
    expect(h.appear).toBe(1);
    expect(pinUniforms(h)['uAppear']!.value).toBe(1);
  });

  it('ignores a step of no time or less', () => {
    const h = new SelectionHighlight(2);
    h.setTracked([0]);
    h.tick(0);
    h.tick(-1);
    h.tick(Number.NaN);
    expect(h.levels[0]).toBe(0);
    expect(h.dim).toBe(0);
  });

  it('pulses the pin', () => {
    const h = new SelectionHighlight(1);
    h.tick(0.1);
    const first = pinUniforms(h)['uPulse']!.value as number;
    h.tick(0.3);
    const second = pinUniforms(h)['uPulse']!.value as number;
    expect(first).not.toBe(second);
    expect(second).toBeGreaterThanOrEqual(0);
    expect(second).toBeLessThanOrEqual(1);
  });
});

describe('SelectionHighlight pins', () => {
  it('shows nothing until something is followed', () => {
    const h = new SelectionHighlight(2);
    h.setPins([[0, 0, 1]]);
    expect(pinsOf(h).visible).toBe(false);
    expect(drawCount(h)).toBe(0);
  });

  it('puts one pin per spot, a little above the surface', () => {
    const h = new SelectionHighlight(2);
    h.setTracked([0, 1]);
    h.setPins([
      [0, 0, 1],
      [0, 1, 0],
    ]);
    expect(pinsOf(h).visible).toBe(true);
    expect(drawCount(h)).toBe(2);
    const p = pinPosition(h);
    expect([p.getX(0), p.getY(0), p.getZ(0)]).toEqual([0, 0, 1.013].map((v) => expect.closeTo(v, 5)));
    expect([p.getX(1), p.getY(1), p.getZ(1)]).toEqual([0, 1.013, 0].map((v) => expect.closeTo(v, 5)));
  });

  it('never shows more than the most it can hold', () => {
    const h = new SelectionHighlight(2);
    h.setTracked([0]);
    h.setPins(Array.from({ length: MAX_PINS + 5 }, () => [1, 0, 0] as [number, number, number]));
    expect(drawCount(h)).toBe(MAX_PINS);
  });

  it('hides the pins for an empty list and when following stops', () => {
    const h = new SelectionHighlight(2);
    h.setTracked([0]);
    h.setPins([[0, 0, 1]]);
    h.setPins([]);
    expect(pinsOf(h).visible).toBe(false);
    expect(drawCount(h)).toBe(0);
    h.setPins([[0, 0, 1]]);
    expect(pinsOf(h).visible).toBe(true);
    h.setTracked(null);
    expect(pinsOf(h).visible).toBe(false);
    expect(drawCount(h)).toBe(0);
  });

  it('scales the marker with the pixel density', () => {
    const h = new SelectionHighlight(1);
    const base = pinUniforms(h)['uSize']!.value as number;
    h.setPixelRatio(2);
    expect(pinUniforms(h)['uSize']!.value).toBe(base * 2);
  });

  it('lists what must be freed', () => {
    const h = new SelectionHighlight(1);
    expect(h.objects).toEqual([pinsOf(h)]);
    expect(h.disposables.length).toBeGreaterThanOrEqual(2);
    for (const item of h.disposables) expect(typeof item.dispose).toBe('function');
  });
});
