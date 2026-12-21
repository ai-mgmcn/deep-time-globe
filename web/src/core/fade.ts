/**
 * How visible a piece of land is at a given age (0 = gone, 1 = fully there).
 *
 * Some pieces only exist for part of the story: the model has no land there before
 * `begin`, or it is gone below `end`. Instead of popping in, they fade over `window`
 * million years. The vertex shader (render/shaders.ts) uses the same formula; the
 * tests here describe what it must do.
 */
export const FADE_WINDOW = 18;

export function featureFade(age: number, begin: number, end: number, maxAge: number, window = FADE_WINDOW): number {
  // A begin at the very oldest age of the model means "always been here"; an end of 0 means "still here".
  const born = begin >= maxAge ? 1 : clamp01((begin - age) / window);
  const alive = end <= 0 ? 1 : clamp01((age - end) / window);
  return born * alive;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}
