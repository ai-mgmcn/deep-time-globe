import { ERUPTIONS, GLACIAL_DEPOSITS, ICE_EPISODES, ICE_STAGES, type Eruption, type GlacialDeposits, type IceEpisode, type IceStage } from '../content/climate';
import { lonLatToVec, type Vec3 } from './geo';

/** The globe's room for glowing places (a shader array holds this many). */
export const MAX_SITES = 16;

/** Sea ice stops this many degrees closer to the pole than land ice (the ocean freezes later). */
const SEA_MARGIN = 10;
/** Million years over which an eruption's glow rises before the main phase and fades after it. */
const GLOW_EASE = 2.5;
/** Million years over which the patches of a glaciation appear before it and go after it (long episodes, so gentle). */
export const GLACIAL_EASE = 4;
/** An eruption counts as "happening" for the caption above this glow level. */
const LABEL_LEVEL = 0.3;
/** A cold world: the icehouse measure reaches 1 when an ice line is at or below this latitude... */
const COLD_LINE = 50;
/** ...and 0 when both lines are at or above this one. */
const WARM_LINE = 85;

export interface IceState {
  /** Latitude (degrees) from which land is under ice, north and south; 90 means none. */
  north: number;
  south: number;
  /** The same for sea ice. */
  seaNorth: number;
  seaSouth: number;
  /** 0 for a warm world with no ice, up to 1 for a cold one. */
  icehouse: number;
}

function smoothstep(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

function seaLine(land: number): number {
  return Math.min(90, land + SEA_MARGIN);
}

/** Where the ice lines were `age` million years ago, interpolated between the stages (clamped outside them). */
export function iceAt(rawAge: number, stages: readonly IceStage[] = ICE_STAGES): IceState {
  const age = Number.isFinite(rawAge) ? rawAge : 0;
  const first = stages[0] as IceStage;
  const last = stages[stages.length - 1] as IceStage;
  let north: number;
  let south: number;
  if (age <= first.age) {
    ({ north, south } = first);
  } else if (age >= last.age) {
    ({ north, south } = last);
  } else {
    let i = 1;
    while ((stages[i] as IceStage).age < age) i++;
    const a = stages[i - 1] as IceStage;
    const b = stages[i] as IceStage;
    const t = (age - a.age) / (b.age - a.age);
    north = a.north + (b.north - a.north) * t;
    south = a.south + (b.south - a.south) * t;
  }
  const coldest = Math.min(north, south);
  return {
    north,
    south,
    seaNorth: seaLine(north),
    seaSouth: seaLine(south),
    icehouse: 1 - smoothstep((coldest - COLD_LINE) / (WARM_LINE - COLD_LINE)),
  };
}

/** The name of the ice episode at `age`, or null in a warm world. */
export function iceLabel(age: number, episodes: readonly IceEpisode[] = ICE_EPISODES): string | null {
  for (const episode of episodes) if (age <= episode.from && age >= episode.to) return episode.name;
  return null;
}

/** A place that glows while its province erupts. */
export interface Site {
  /** Present-day unit vector, in the plates' own frame (three.js axes). */
  x: number;
  y: number;
  z: number;
  /** Index of the plate that holds the place. */
  plate: number;
  /** Size of the glow in degrees, and the cosine of it (what the shader compares against). */
  radius: number;
  cosRadius: number;
  /** Index into whichever list the site came from (the eruptions, or the glacial deposits). */
  eruption: number;
}

/** Anything that glows on the globe for a while at a few places: an eruption or a glaciation. */
export interface SiteSource {
  age: number;
  span: number;
  radius: number;
  places: readonly { lat: number; lon: number }[];
}

/**
 * Turns the places of a list (the eruptions by default, or the glacial deposits) into sites. `pick` says which
 * plate holds a present-day point, or null if the point is not on land in the map; those places are left out.
 * At most MAX_SITES come back from one call. A site's `eruption` is its entry's index in the list given.
 */
export function resolveSites(pick: (point: Vec3) => number | null, eruptions: readonly SiteSource[] = ERUPTIONS): Site[] {
  const sites: Site[] = [];
  eruptions.forEach((eruption, index) => {
    for (const place of eruption.places) {
      if (sites.length >= MAX_SITES) return;
      const point = lonLatToVec(place.lon, place.lat);
      const plate = pick(point);
      if (plate === null) continue;
      sites.push({
        x: point[0],
        y: point[1],
        z: point[2],
        plate,
        radius: eruption.radius,
        cosRadius: Math.cos((eruption.radius * Math.PI) / 180),
        eruption: index,
      });
    }
  });
  return sites;
}

/**
 * How strongly each eruption glows at `age`, 0 to 1: full across the real main phase, and easing out over
 * 2.5 Myr on both sides. The easing is there so the glow lasts long enough to see; the real eruptions were
 * shorter than that.
 */
export function eruptionLevels(age: number, eruptions: readonly Eruption[] = ERUPTIONS, out?: Float32Array): Float32Array {
  return levelsAt(age, eruptions, GLOW_EASE, out);
}

/**
 * How strongly each glaciation's markers show at `age`, 0 to 1: full across the whole window of the glaciation, and
 * easing out over 4 Myr (GLACIAL_EASE) on both sides so that they appear and go gently. `ease` can be changed
 * for tests.
 */
export function glacialLevels(
  age: number,
  deposits: readonly GlacialDeposits[] = GLACIAL_DEPOSITS,
  ease = GLACIAL_EASE,
  out?: Float32Array,
): Float32Array {
  return levelsAt(age, deposits, ease, out);
}

/**
 * Full level across `span` around `age`, easing to zero over `ease` million years either side. If `out` has just the
 * right length it is filled and returned instead of a new array, so a caller that asks every frame allocates nothing.
 */
function levelsAt(age: number, items: readonly Pick<SiteSource, 'age' | 'span'>[], ease: number, out?: Float32Array): Float32Array {
  const levels = out && out.length === items.length ? out : new Float32Array(items.length);
  if (!Number.isFinite(age)) return levels.fill(0);
  items.forEach((item, i) => {
    const outside = Math.abs(age - item.age) - item.span / 2;
    levels[i] = outside <= 0 ? 1 : 1 - smoothstep(outside / ease);
  });
  return levels;
}

/** The most active site that glows at least this much, or null. The view turns to it. */
export function strongestSite(sites: readonly Site[], levels: ArrayLike<number>, threshold = 0.5): Site | null {
  let best: Site | null = null;
  let bestLevel = 0;
  for (const site of sites) {
    const level = levels[site.eruption] ?? 0;
    if (level >= threshold && (best === null || level > bestLevel)) {
      best = site;
      bestLevel = level;
    }
  }
  return best;
}

/** "Lava floods: Siberian Traps" for the strongest eruption that is glowing, or null. */
export function eruptionLabel(age: number, eruptions: readonly Eruption[] = ERUPTIONS): string | null {
  const levels = eruptionLevels(age, eruptions);
  let best = -1;
  for (let i = 0; i < levels.length; i++) {
    if ((levels[i] as number) > LABEL_LEVEL && (best < 0 || (levels[i] as number) > (levels[best] as number))) best = i;
  }
  return best < 0 ? null : `Lava floods: ${(eruptions[best] as Eruption).name}`;
}

/** Before this age (million years) there were no plants on land: spores in the Middle Ordovician, about 470 Ma. */
export const PLANTS_BEGIN = 470;
/** From this age on there were forests (the Devonian, with trees by about 385 Ma, and swamp forests by 360 Ma). */
export const FORESTS_BY = 360;

/**
 * How green the land was, 0 (bare rock and sand) to 1 (plants everywhere). Land plants came late in Earth's
 * story, so the oldest continents are drawn bare. The change is gradual because it was.
 */
export function greenAt(age: number): number {
  const t = (PLANTS_BEGIN - age) / (PLANTS_BEGIN - FORESTS_BY);
  const x = Math.min(Math.max(Number.isFinite(t) ? t : 1, 0), 1);
  return x * x * (3 - 2 * x);
}
