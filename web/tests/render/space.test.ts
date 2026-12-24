import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ORBIT_RADIUS, PLANETS, SpaceScene } from '../../src/render/space';

type Uniforms = Record<string, THREE.IUniform>;
const uniformsOf = (object: THREE.Object3D): Uniforms => ((object as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;

/** The planets, in the order of PLANETS: groups holding the ball (and Saturn's ring). */
const holders = (scene: SpaceScene) => scene.bodies.children.filter((c) => c.type === 'Group');

describe('SpaceScene', () => {
  it('is hidden while looking close at Earth and shown in the wide view', () => {
    const s = new SpaceScene();
    expect(s.bodies.visible).toBe(false);
    s.setAmount(0.005);
    expect(s.bodies.visible).toBe(false);
    s.setAmount(0.5);
    expect(s.bodies.visible).toBe(true);
    s.setAmount(0);
    expect(s.bodies.visible).toBe(false);
  });

  it('fades the glow and the paths with the amount, and grows the Sun and planets from nothing', () => {
    const s = new SpaceScene();
    s.setAmount(0.6);
    const [sun, glow, path] = s.bodies.children as [THREE.Mesh, THREE.Mesh, THREE.LineLoop];
    expect(uniformsOf(glow)['uOpacity']!.value).toBe(0.6);
    expect((path.material as THREE.LineBasicMaterial).opacity).toBeCloseTo(0.18, 6);
    // Past the first half of the glide the bodies are full size.
    expect(sun.scale.x).toBeCloseTo(0.4 + 0.6 * 0.6, 6);
    for (const holder of holders(s)) expect(holder.scale.x).toBe(1);
    s.setAmount(1);
    expect(sun.scale.x).toBe(1);
    // Early in the glide they are small, and smaller still the closer it starts.
    s.setAmount(0.25);
    for (const holder of holders(s)) expect(holder.scale.x).toBeCloseTo(0.5, 6);
    expect(sun.scale.x).toBeCloseTo(0.5 * (0.4 + 0.6 * 0.25), 6);
    s.setAmount(0.1);
    for (const holder of holders(s)) expect(holder.scale.x).toBeLessThan(0.15);
  });

  it('draws the Sun and the planets as solid balls that hide whatever is behind them', () => {
    const s = new SpaceScene();
    const sun = s.bodies.children[0] as THREE.Mesh;
    const balls = holders(s).map((h) => h.children[0] as THREE.Mesh);
    expect(balls).toHaveLength(PLANETS.length);
    for (const body of [sun, ...balls]) {
      const material = body.material as THREE.ShaderMaterial;
      // A see-through ball (transparent, or one that does not write depth) lets Earth and the paths show through it.
      expect(material.transparent).toBe(false);
      expect(material.depthWrite).toBe(true);
      expect(material.depthTest).toBe(true);
      expect(material.blending).toBe(THREE.NormalBlending);
      expect(material.uniforms['uOpacity']).toBeUndefined();
    }
  });

  it('has the seven other planets, with rings only for Saturn', () => {
    const s = new SpaceScene();
    expect(PLANETS.map((p) => p.name)).toEqual(['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']);
    const parts = holders(s).map((h) => h.children.length);
    expect(parts).toEqual(PLANETS.map((p) => (p.rings ? 2 : 1)));
    // sizes: the ball of each planet is scaled to its size
    holders(s).forEach((h, i) => expect(h.children[0]!.scale.x).toBe(PLANETS[i]!.size));
  });

  it('keeps every planet on its own circle round the Sun', () => {
    const s = new SpaceScene();
    for (const angle of [0, 1.3, 40]) {
      s.setAngle(angle);
      holders(s).forEach((h, i) => {
        expect(Math.hypot(h.position.x, h.position.z)).toBeCloseTo(PLANETS[i]!.orbit, 6);
        expect(h.position.y).toBe(0);
      });
    }
  });

  it('moves each planet at its own pace as Earth goes round', () => {
    const s = new SpaceScene();
    const earthAngle = 2.5;
    s.setAngle(earthAngle);
    holders(s).forEach((h, i) => {
      const spec = PLANETS[i]!;
      const expected = spec.start + earthAngle * spec.pace;
      expect(h.position.x).toBeCloseTo(Math.cos(expected) * spec.orbit, 6);
      expect(h.position.z).toBeCloseTo(Math.sin(expected) * spec.orbit, 6);
    });
    // the inner planets overtake Earth, the outer ones fall behind
    expect(PLANETS[0]!.pace).toBeGreaterThan(1);
    expect(PLANETS[6]!.pace).toBeLessThan(0.01);
  });

  it('draws a path for Earth and for every other planet', () => {
    const s = new SpaceScene();
    const paths = s.bodies.children.filter((c) => c.type === 'LineLoop') as THREE.LineLoop[];
    expect(paths).toHaveLength(1 + PLANETS.length);
    expect(paths.slice(1).map((p) => p.scale.x * ORBIT_RADIUS)).toEqual(PLANETS.map((p) => expect.closeTo(p.orbit, 6)));
  });

  it('keeps time for the shimmer, and ignores time that does not move forward', () => {
    const s = new SpaceScene();
    const sun = s.bodies.children[0]!;
    s.tick(0.5);
    s.tick(0.25);
    expect(uniformsOf(sun)['uTime']!.value).toBe(0.75);
    s.tick(0);
    s.tick(-3);
    s.tick(Number.NaN);
    expect(uniformsOf(sun)['uTime']!.value).toBe(0.75);
  });

  it('keeps the Milky Way centred on the camera', () => {
    const s = new SpaceScene();
    s.follow(new THREE.Vector3(3, -4, 5));
    expect(s.backdrop.position.toArray()).toEqual([3, -4, 5]);
    expect(s.backdrop.frustumCulled).toBe(false);
  });

  it('draws the Milky Way first and behind everything, so solid Earth is never seen through it', () => {
    const s = new SpaceScene();
    const material = s.backdrop.material as THREE.ShaderMaterial;
    // Transparent objects are drawn after all opaque ones; the sky must be in the opaque group, drawn first.
    expect(material.transparent).toBe(false);
    expect(material.depthTest).toBe(false);
    expect(material.depthWrite).toBe(false);
    expect(material.blending).toBe(THREE.AdditiveBlending);
    expect(s.backdrop.renderOrder).toBeLessThan(0);
  });

  it('lists everything it created so it can be freed', () => {
    const s = new SpaceScene();
    expect(s.disposables.length).toBeGreaterThan(10);
    for (const item of s.disposables) expect(typeof item.dispose).toBe('function');
    expect(new Set(s.disposables).size).toBe(s.disposables.length); // nothing listed twice
    expect(() => s.disposables.forEach((d) => d.dispose())).not.toThrow();
  });
});
