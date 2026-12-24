import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SITES as CLIMATE_MAX_SITES } from '../../src/core/climate';
import { reliefLook } from '../../src/core/relief';
import { decodeRelief } from '../../src/data/relief';
import { Globe, type IceLook, type LavaSite } from '../../src/render/globe';
import { MAX_SITES as SHADER_MAX_SITES } from '../../src/render/shaders';
import { fixtureData, reliefBuffer, stubRenderer } from '../helpers';

afterEach(() => vi.restoreAllMocks());

function make() {
  const renderer = stubRenderer();
  const globe = new Globe(document.createElement('canvas'), fixtureData(), () => renderer);
  const uniforms = (globe as unknown as { landUniforms: Record<string, THREE.IUniform> }).landUniforms;
  const sea = (globe as unknown as { seaUniforms: Record<string, THREE.IUniform> }).seaUniforms;
  return { globe, uniforms, sea };
}

const relief = () => decodeRelief(reliefBuffer(4, 2, 6500, [0, 10, 20, 30, 40, 50, 60, 70]));
const warm: IceLook = { north: 90, south: 90, seaNorth: 90, seaSouth: 90, icehouse: 0 };
const site = (overrides: Partial<LavaSite> = {}): LavaSite => ({ x: 0, y: 0, z: 1, plate: 0, cosRadius: 0.99, eruption: 0, ...overrides });

describe('the shaders and the climate code agree', () => {
  it('on how many places can erupt at once', () => {
    expect(SHADER_MAX_SITES).toBe(CLIMATE_MAX_SITES);
  });
});

describe('the land mesh', () => {
  it('is cut into smaller triangles so that the ground can rise', () => {
    const { globe } = make();
    const scene = (globe as unknown as { scene: THREE.Scene }).scene;
    const earth = scene.children[3]!;
    const land = earth.children[3] as THREE.Mesh;
    expect(land.geometry.index!.count).toBeGreaterThan(fixtureData().land.index.length);
  });
});

describe('terrain', () => {
  it('starts flat, and shows nothing it was not given', () => {
    const { uniforms } = make();
    expect(uniforms['uReliefOn']!.value).toBe(0);
    expect((uniforms['uRelief']!.value as THREE.DataTexture).image.width).toBe(1);
  });

  it('raises the ground once the terrain arrives, and flattens it again when it is taken away', () => {
    const { globe, uniforms } = make();
    globe.setRelief(relief());
    const texture = uniforms['uRelief']!.value as THREE.DataTexture;
    expect(texture.image.width).toBe(4);
    expect(texture.image.height).toBe(2);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture.generateMipmaps).toBe(true);
    expect(uniforms['uReliefOn']!.value).toBe(1);
    globe.setRelief(null);
    expect(uniforms['uReliefOn']!.value).toBe(0);
    expect((uniforms['uRelief']!.value as THREE.DataTexture).image.width).toBe(1);
  });

  it('can be switched off and on again', () => {
    const { globe, uniforms } = make();
    globe.setRelief(relief());
    globe.setLayers({ relief: false, climate: true });
    expect(uniforms['uReliefOn']!.value).toBe(0);
    globe.setLayers({ relief: true, climate: true });
    expect(uniforms['uReliefOn']!.value).toBe(1);
  });

  it('stays off if the switch is on but no terrain has arrived', () => {
    const { globe, uniforms } = make();
    globe.setLayers({ relief: true, climate: true });
    expect(uniforms['uReliefOn']!.value).toBe(0);
  });

  it('frees the old terrain when a new one arrives, and everything at the end', () => {
    const textureDispose = vi.spyOn(THREE.Texture.prototype, 'dispose');
    const { globe } = make();
    globe.setRelief(relief());
    expect(textureDispose).not.toHaveBeenCalled();
    globe.setRelief(relief());
    expect(textureDispose).toHaveBeenCalledTimes(1);
    globe.dispose();
    // the rotations, the blank terrain and the second terrain
    expect(textureDispose).toHaveBeenCalledTimes(4);
  });

  it('is bare before there were plants on land, and green after', () => {
    const { globe, uniforms } = make();
    globe.setAge(0);
    expect(uniforms['uGreen']!.value).toBe(1);
    globe.setAge(700);
    expect(uniforms['uGreen']!.value).toBe(0);
    globe.setAge(415);
    expect(uniforms['uGreen']!.value as number).toBeGreaterThan(0);
    expect(uniforms['uGreen']!.value as number).toBeLessThan(1);
  });

  it('is softer and lower for older times', () => {
    const { globe, uniforms } = make();
    globe.setAge(0);
    expect(uniforms['uReliefLod']!.value).toBe(0);
    expect(uniforms['uReliefAmt']!.value).toBe(1);
    globe.setAge(300);
    expect(uniforms['uReliefLod']!.value).toBeCloseTo(reliefLook(300).lod, 10);
    expect(uniforms['uReliefAmt']!.value).toBeCloseTo(reliefLook(300).amount, 10);
    expect(uniforms['uReliefLod']!.value as number).toBeGreaterThan(0);
  });
});

describe('ice', () => {
  it('starts with none: a line at 90 degrees is no ice', () => {
    const { uniforms, sea } = make();
    expect(uniforms['uIceN']!.value).toBe(90);
    expect(uniforms['uIceS']!.value).toBe(90);
    expect(uniforms['uIcehouse']!.value).toBe(0);
    expect(sea['uSeaN']!.value).toBe(90);
    expect(sea['uSeaS']!.value).toBe(90);
  });

  it('sets where land and sea freeze, in degrees of latitude, and how cold the world is', () => {
    const { globe, uniforms, sea } = make();
    globe.setClimate({ north: 90, south: 50, seaNorth: 90, seaSouth: 60, icehouse: 0.8 }, [], []);
    expect(uniforms['uIceN']!.value).toBe(90); // 90 degrees means never
    expect(uniforms['uIceS']!.value).toBe(50);
    expect(sea['uSeaN']!.value).toBe(90);
    expect(sea['uSeaS']!.value).toBe(60);
    expect(uniforms['uIcehouse']!.value).toBe(0.8);
  });

  it('keeps the lines inside 0 to 90 degrees, and treats a number that is not one as no ice', () => {
    const { globe, uniforms } = make();
    globe.setClimate({ north: -20, south: 120, seaNorth: Number.NaN, seaSouth: 70, icehouse: 1 }, [], []);
    expect(uniforms['uIceN']!.value).toBe(0);
    expect(uniforms['uIceS']!.value).toBe(90);
    expect((globe as unknown as { seaUniforms: Record<string, THREE.IUniform> }).seaUniforms['uSeaN']!.value).toBe(90);
  });

  it('treats a line at the equator as freezing everything', () => {
    const { globe, uniforms } = make();
    globe.setClimate({ north: 0, south: -5, seaNorth: 0, seaSouth: 0, icehouse: 1 }, [], []);
    expect(uniforms['uIceN']!.value).toBe(0);
    expect(uniforms['uIceS']!.value).toBe(0);
  });

  it('clears the ice when given none', () => {
    const { globe, uniforms } = make();
    globe.setClimate({ north: 60, south: 60, seaNorth: 70, seaSouth: 70, icehouse: 1 }, [], []);
    globe.setClimate(null, [], []);
    expect(uniforms['uIceN']!.value).toBe(90);
    expect(uniforms['uIcehouse']!.value).toBe(0);
  });
});

describe('lava', () => {
  it('lights each province with how active it is', () => {
    const { globe, uniforms } = make();
    globe.setClimate(warm, [site({ x: 1, y: 0, z: 0, plate: 3, eruption: 1 }), site({ eruption: 0 })], [0.25, 0.75]);
    expect(uniforms['uSiteCount']!.value).toBe(2);
    const dir = uniforms['uSiteDir']!.value as THREE.Vector4[];
    const info = uniforms['uSiteInfo']!.value as THREE.Vector2[];
    expect(dir[0]!.toArray()).toEqual([1, 0, 0, 3]);
    expect(info[0]!.toArray()).toEqual([0.99, 0.75]);
    expect(info[1]!.toArray()).toEqual([0.99, 0.25]);
  });

  it('treats a province with no level as quiet, and never takes more than the shader has room for', () => {
    const { globe, uniforms } = make();
    globe.setClimate(warm, [site({ eruption: 5 })], []);
    expect((uniforms['uSiteInfo']!.value as THREE.Vector2[])[0]!.y).toBe(0);
    globe.setClimate(warm, Array.from({ length: 40 }, () => site()), [1]);
    expect(uniforms['uSiteCount']!.value).toBe(SHADER_MAX_SITES);
  });

  it('keeps time for the glow as the globe ticks', () => {
    const { globe, uniforms } = make();
    globe.tick(0.5);
    globe.tick(0.25);
    expect(uniforms['uTime']!.value).toBeCloseTo(0.75, 10);
  });
});

describe('places where ice has left its mark', () => {
  it('start with none, and take their place and strength from the lists given', () => {
    const { globe, uniforms } = make();
    expect(uniforms['uPatchCount']!.value).toBe(0);
    globe.setClimate(warm, [], [], [site({ x: 0, y: 1, z: 0, plate: 2, cosRadius: 0.98, eruption: 1 })], [0.1, 0.6]);
    expect(uniforms['uPatchCount']!.value).toBe(1);
    expect((uniforms['uPatchDir']!.value as THREE.Vector4[])[0]!.toArray()).toEqual([0, 1, 0, 2]);
    expect((uniforms['uPatchInfo']!.value as THREE.Vector2[])[0]!.toArray()).toEqual([0.98, 0.6]);
  });

  it('do not mix with the lava places', () => {
    const { globe, uniforms } = make();
    globe.setClimate(warm, [site({ plate: 5 })], [1], [site({ plate: 6 })], [1]);
    expect((uniforms['uSiteDir']!.value as THREE.Vector4[])[0]!.w).toBe(5);
    expect((uniforms['uPatchDir']!.value as THREE.Vector4[])[0]!.w).toBe(6);
  });

  it('never take more than the shader has room for, and count a place with no level as quiet', () => {
    const { globe, uniforms } = make();
    globe.setClimate(warm, [], [], Array.from({ length: 40 }, () => site()), []);
    expect(uniforms['uPatchCount']!.value).toBe(SHADER_MAX_SITES);
    expect((uniforms['uPatchInfo']!.value as THREE.Vector2[])[0]!.y).toBe(0);
  });

  it('go when ice and lava are switched off, and when the globe is told there are none', () => {
    const { globe, uniforms } = make();
    globe.setClimate(warm, [], [], [site()], [1]);
    globe.setLayers({ relief: true, climate: false });
    globe.setClimate(warm, [], [], [site()], [1]);
    expect(uniforms['uPatchCount']!.value).toBe(0);
    globe.setLayers({ relief: true, climate: true });
    globe.setClimate(warm, [], []);
    expect(uniforms['uPatchCount']!.value).toBe(0);
  });
});

describe('the climate switch', () => {
  it('hides the ice and the lava and brings them back', () => {
    const { globe, uniforms, sea } = make();
    const ice: IceLook = { north: 60, south: 60, seaNorth: 70, seaSouth: 70, icehouse: 1 };
    globe.setClimate(ice, [site()], [1]);
    globe.setLayers({ relief: true, climate: false });
    globe.setClimate(ice, [site()], [1]);
    expect(uniforms['uIceN']!.value).toBe(90);
    expect(uniforms['uIcehouse']!.value).toBe(0);
    expect(sea['uSeaS']!.value).toBe(90);
    expect(uniforms['uSiteCount']!.value).toBe(0);
    globe.setLayers({ relief: true, climate: true });
    globe.setClimate(ice, [site()], [1]);
    expect(uniforms['uIceN']!.value).toBe(60);
    expect(uniforms['uSiteCount']!.value).toBe(1);
  });
});

describe('after dispose', () => {
  it('ignores terrain, switches and climate', () => {
    const { globe, uniforms } = make();
    globe.dispose();
    globe.setRelief(relief());
    globe.setLayers({ relief: true, climate: true });
    globe.setClimate({ north: 60, south: 60, seaNorth: 70, seaSouth: 70, icehouse: 1 }, [site()], [1]);
    expect(uniforms['uReliefOn']!.value).toBe(0);
    expect(uniforms['uIceN']!.value).toBe(90);
    expect(uniforms['uSiteCount']!.value).toBe(0);
  });
});
