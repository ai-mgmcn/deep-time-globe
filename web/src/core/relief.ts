/**
 * How the ground should look at a given age.
 *
 * The terrain file holds today's land heights. Nobody knows the shape of mountains hundreds of millions of
 * years ago, so older times show the same land carried back but softened: the picture is blurred (a higher
 * detail level of the texture) and the heights are lowered, the more so the older the time.
 */

/** Beyond this age (million years) the terrain is as soft as it gets. */
export const RELIEF_SOFT_AGE = 540;
/** The blur at its softest, as a level of the texture's mip chain (each level halves the detail). */
export const RELIEF_MAX_LOD = 5.5;
/** How much of today's height is left at the softest. */
export const RELIEF_MIN_AMOUNT = 0.5;

export interface ReliefLook {
  /** Texture detail level to read: 0 is the sharpest. */
  lod: number;
  /** Multiplier for heights, 1 for today. */
  amount: number;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

export function reliefLook(age: number): ReliefLook {
  const t = Math.min(Math.max(Number.isFinite(age) ? age / RELIEF_SOFT_AGE : 0, 0), 1);
  const s = smooth(t);
  return { lod: RELIEF_MAX_LOD * s, amount: 1 - (1 - RELIEF_MIN_AMOUNT) * s };
}
