/** GLSL for the globe. Rotations live in a one-row float texture, one texel (x, y, z, w) per plate. */

const ROTATE = /* glsl */ `
vec3 rotateBy(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
float hash11(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}
`;

/** Smooth value noise, shared by the sky and by the ragged edge of the ice. */
const NOISE = /* glsl */ `
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return s;
}
/**
 * How far the edge of the ice wanders from a straight line of latitude, in degrees (about 3 either way). Real ice
 * edges are ragged and not known exactly, so the line is drawn soft and uneven on purpose. It depends only on where
 * on Earth a point is, so land and sea agree.
 */
float iceWobble(vec3 d) {
  return (noise(d * 3.1 + 5.0) - 0.5) * 5.0 + (noise(d * 7.7 + 11.0) - 0.5) * 2.0;
}
/** Ice from a line of latitude poleward (degrees; a line at 90 means no ice, and the cap grows in as the line leaves the pole). */
float iceCover(float latDeg, float lineN, float lineS, float wobble) {
  float north = smoothstep(lineN - 3.0 + wobble, lineN + 1.0 + wobble, latDeg) * clamp((90.0 - lineN) / 8.0, 0.0, 1.0);
  float south = smoothstep(lineS - 3.0 + wobble, lineS + 1.0 + wobble, -latDeg) * clamp((90.0 - lineS) / 8.0, 0.0, 1.0);
  return max(north, south);
}
`;

/**
 * Ground height. The relief file is a world map (longitude across, latitude down) of how high the land is,
 * stored as the square root of the height so that low ground keeps its detail. A point on the land is looked up
 * by where it is on today's Earth, which is where its vertex sits before the plate carries it away.
 */
const RELIEF = /* glsl */ `
uniform sampler2D uRelief;
uniform float uReliefOn;
uniform float uReliefLod;
uniform float uReliefAmt;
uniform float uReliefHeight;
// The mesh has a point about every degree and the terrain a texel about every fifth of a degree, so the mesh reads a blurrier level.
const float VERTEX_BLUR = 2.0;
float groundAt(vec3 d, float lod) {
  // At the poles x and z are both 0, where atan is undefined; any longitude will do there.
  float lon = atan(d.x, abs(d.x) + abs(d.z) < 1e-6 ? 1.0 : d.z);
  vec2 uv = vec2(lon * 0.15915494 + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) * 0.31830989);
  float v = textureLod(uRelief, uv, lod).r;
  return v * v;
}
vec3 eastOf(vec3 d) {
  vec3 e = cross(vec3(0.0, 1.0, 0.0), d);
  float l = length(e);
  return l > 1e-4 ? e / l : vec3(1.0, 0.0, 0.0);
}
`;

/** Land and outlines: every vertex belongs to a plate and is turned by that plate's rotation. */
export const PLATE_VERTEX = /* glsl */ `
uniform sampler2D uQuats;
uniform float uAge;
uniform float uRadius;
uniform float uStatic;
uniform float uFade;
uniform float uMaxAge;
attribute float aPlate;
attribute vec2 aValid;
varying vec3 vPos;
varying vec3 vSrc;
varying vec3 vViewNormal;
varying vec3 vViewEast;
varying vec3 vViewNorth;
varying float vPlate;
varying float vFade;
varying float vMark;
${ROTATE}
${RELIEF}
void main() {
  vec4 q = texelFetch(uQuats, ivec2(int(aPlate + 0.5), 0), 0);
  bool moving = uStatic < 0.5;
  vec3 d = normalize(position);
  vec3 p = moving ? rotateBy(q, position) : position;
  vPos = p;
  vSrc = d;
  vPlate = aPlate;
  // Plates that carry the followed place are marked in the texture's second row (0 or 1 per plate).
  vMark = moving ? texelFetch(uQuats, ivec2(int(aPlate + 0.5), 1), 0).r : 0.0;
  vViewNormal = normalMatrix * p;
  // The directions "east" and "north" on the ground, carried along with the plate, let the fragment
  // shader tilt the surface to match the slope.
  vec3 east = eastOf(d);
  vec3 north = cross(d, east);
  vViewEast = normalMatrix * (moving ? rotateBy(q, east) : east);
  vViewNorth = normalMatrix * (moving ? rotateBy(q, north) : north);
  // A plate-sized offset keeps overlapping plates from flickering against each other.
  float radius = uRadius + 0.0006 * hash11(aPlate + 1.0);
  // The ground rises where today's land is high, softened and lowered for older times (see core/relief.ts).
  if (moving && uReliefOn > 0.5) radius += groundAt(d, uReliefLod + VERTEX_BLUR) * uReliefHeight * uReliefAmt;
  // Pieces that exist only for part of the story fade in and out instead of popping (see core/fade.ts).
  float born = aValid.x >= uMaxAge ? 1.0 : clamp((aValid.x - uAge) / uFade, 0.0, 1.0);
  float alive = aValid.y <= 0.0 ? 1.0 : clamp((uAge - aValid.y) / uFade, 0.0, 1.0);
  vFade = born * alive;
  gl_Position = vFade > 0.002
    ? projectionMatrix * modelViewMatrix * vec4(p * radius, 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/** The most places that can erupt at once (the same number is in core/climate.ts). */
export const MAX_SITES = 16;

export const LAND_FRAGMENT = /* glsl */ `
varying vec3 vPos;
varying vec3 vSrc;
uniform float uDim;
varying vec3 vViewNormal;
varying vec3 vViewEast;
varying vec3 vViewNorth;
varying float vPlate;
varying float vFade;
varying float vMark;
uniform float uAppear;
uniform vec3 uLight;
uniform float uTime;
// Ice: the latitude (degrees) from which land is frozen in each hemisphere (90 means none), and how cold the world is.
uniform float uIceN;
uniform float uIceS;
uniform float uIcehouse;
// How green the land is: 0 before there were plants on land, 1 once there were forests.
uniform float uGreen;
// Volcanic provinces: where each one is on today's map (xyz), its plate (w), how wide (cosine of its radius) and how active (0 to 1).
uniform int uSiteCount;
uniform vec4 uSiteDir[${MAX_SITES}];
uniform vec2 uSiteInfo[${MAX_SITES}];
// Places where ice has left its mark from a cold episode (tillites): same layout, shown as ice on the land there.
uniform int uPatchCount;
uniform vec4 uPatchDir[${MAX_SITES}];
uniform vec2 uPatchInfo[${MAX_SITES}];
${ROTATE}
${RELIEF}
${NOISE}
void main() {
  float y = vPos.y;
  float lat = abs(y);
  vec3 tropics = vec3(0.20, 0.50, 0.33);
  vec3 dry = vec3(0.62, 0.67, 0.42);
  vec3 temperate = vec3(0.42, 0.66, 0.40);
  vec3 color = mix(tropics, dry, smoothstep(0.15, 0.45, lat) * 0.55);
  color = mix(color, temperate, smoothstep(0.45, 0.65, lat));
  // Far from the equator without ice the land is a paler, cooler green (forest and tundra).
  color = mix(color, vec3(0.50, 0.62, 0.50), smoothstep(0.80, 0.97, lat) * 0.6);
  // Before plants reached the land it was bare rock and sand, a little darker toward the poles.
  vec3 bare = mix(vec3(0.60, 0.50, 0.38), vec3(0.47, 0.43, 0.40), smoothstep(0.25, 0.85, lat));
  color = mix(bare, color, uGreen);
  // Each plate is a touch lighter or darker so the pieces read as separate.
  color *= 0.94 + 0.12 * hash11(vPlate + 7.0);

  vec3 d = normalize(vSrc);
  vec3 n = normalize(vViewNormal);
  float ground = 0.0;
  if (uReliefOn > 0.5) {
    vec3 east = eastOf(d);
    vec3 north = cross(d, east);
    const float s = 0.0035;
    // Read a blurrier level where a pixel covers many texels (far away, small screens), so ranges do not sparkle.
    float texelsPerPixel = length(fwidth(d)) * float(textureSize(uRelief, 0).x) * 0.15915494;
    float lod = max(uReliefLod, log2(max(texelsPerPixel, 1.0)));
    float hE = groundAt(normalize(d + east * s), lod);
    float hW = groundAt(normalize(d - east * s), lod);
    float hN = groundAt(normalize(d + north * s), lod);
    float hS = groundAt(normalize(d - north * s), lod);
    ground = groundAt(d, lod);
    float scale = uReliefHeight * uReliefAmt / (2.0 * s);
    n = normalize(n - normalize(vViewEast) * ((hE - hW) * scale) - normalize(vViewNorth) * ((hN - hS) * scale));
    // Bare rock and thin air up high.
    color = mix(color, vec3(0.52, 0.45, 0.35), smoothstep(0.07, 0.34, ground) * 0.75);
    color = mix(color, vec3(0.66, 0.62, 0.57), smoothstep(0.45, 0.80, ground) * 0.6);
    // Snow caps on high peaks, only while the world is cold enough to have a snow line.
    float snowLine = mix(0.78, 0.14, smoothstep(0.0, 0.95, lat));
    color = mix(color, vec3(0.93, 0.95, 0.98), uIcehouse * smoothstep(snowLine - 0.05, snowLine + 0.07, ground));
  }

  // Ice sheets: land poleward of the ice line is frozen, and the ice smooths over the ground below.
  float frozen = iceCover(degrees(asin(clamp(y, -1.0, 1.0))), uIceN, uIceS, iceWobble(normalize(vPos)));
  // Evidence of ice (glacial deposits): a patch of ice on the land around each known place, with a ragged edge that
  // stays with the land as the plate moves. It is a marker, not a map of the ice sheet.
  for (int i = 0; i < ${MAX_SITES}; i++) {
    if (i >= uPatchCount) break;
    vec4 site = uPatchDir[i];
    vec2 info = uPatchInfo[i];
    if (info.y > 0.001 && abs(site.w - vPlate) < 0.5) {
      float closeness = dot(d, site.xyz) + (noise(d * 23.0) - 0.5) * 0.0035;
      frozen = max(frozen, smoothstep(info.x, mix(info.x, 1.0, 0.45), closeness) * info.y);
    }
  }
  vec3 sphereNormal = normalize(vViewNormal);
  n = normalize(mix(n, sphereNormal, frozen * 0.75));
  color = mix(color, vec3(0.92, 0.95, 0.98), frozen * 0.94);

  vec3 light = normalize(uLight);
  float diffuse = 0.46 + 0.54 * max(dot(n, light), 0.0);
  // Land that is just appearing shimmers a little, so the eye notices something new is arriving.
  // While a place is followed, everything else steps back.
  float mark = vMark * uAppear;
  vec3 lit = color * diffuse * (1.0 - 0.5 * uDim * (1.0 - mark));

  // Lava: a glowing patch over each province while it erupts.
  float lava = 0.0;
  for (int i = 0; i < ${MAX_SITES}; i++) {
    if (i >= uSiteCount) break;
    vec4 site = uSiteDir[i];
    vec2 info = uSiteInfo[i];
    if (info.y > 0.001 && abs(site.w - vPlate) < 0.5) {
      float near = smoothstep(info.x, mix(info.x, 1.0, 0.65), dot(d, site.xyz));
      lava = max(lava, near * info.y);
    }
  }
  if (lava > 0.0) {
    // Slow, wide swells of brightness (not fine stripes): the glow breathes.
    float flicker = 0.86 + 0.14 * sin(uTime * 2.2 + dot(d, vec3(11.0, 17.0, 7.0)));
    vec3 fire = mix(vec3(0.85, 0.14, 0.03), vec3(1.0, 0.78, 0.30), lava * lava);
    lit = mix(lit, fire * flicker, clamp(lava * 1.1, 0.0, 0.95));
  }

  // Snow and ice are bright: they hold their light even where the sun is low.
  lit = mix(lit, vec3(0.94, 0.97, 1.0) * (0.74 + 0.26 * diffuse) * (1.0 - 0.5 * uDim * (1.0 - mark)), frozen * 0.8);
  // The plates under the followed place glow softly instead of being outlined.
  lit = mix(lit, vec3(0.55, 0.93, 1.0) * (0.72 + 0.28 * diffuse), 0.5 * mark);
  lit = mix(lit, vec3(0.70, 0.93, 1.0), (1.0 - vFade) * 0.55);
  gl_FragColor = vec4(lit, vFade);
}
`;

export const OUTLINE_FRAGMENT = /* glsl */ `
uniform vec4 uColor;
uniform float uDim;
uniform float uAppear;
varying vec3 vViewNormal;
varying float vPlate;
varying float vFade;
varying float vMark;
void main() {
  float mark = vMark * uAppear;
  float alpha = uColor.a * (1.0 - 0.55 * uDim * (1.0 - mark)) + 0.35 * mark;
  gl_FragColor = vec4(mix(uColor.rgb, vec3(0.8, 0.97, 1.0), mark), alpha * vFade);
}
`;

export const OCEAN_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vObj;
void main() {
  vNormal = normalize(normalMatrix * position);
  vObj = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const OCEAN_FRAGMENT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vObj;
uniform vec3 uLight;
${NOISE}
// Sea ice: the latitude (degrees) from which the sea is frozen in each hemisphere (90 means none).
uniform float uSeaN;
uniform float uSeaS;
void main() {
  vec3 n = normalize(vNormal);
  vec3 light = normalize(uLight);
  float facing = clamp(n.z, 0.0, 1.0);
  vec3 deep = vec3(0.035, 0.13, 0.27);
  vec3 shallow = vec3(0.09, 0.32, 0.50);
  vec3 color = mix(shallow, deep, pow(facing, 0.7));
  color *= 0.62 + 0.55 * max(dot(n, light), 0.0);
  float spec = pow(max(dot(reflect(-light, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);
  color += vec3(0.10, 0.16, 0.2) * spec;
  vec3 here = normalize(vObj);
  float frozen = iceCover(degrees(asin(clamp(here.y, -1.0, 1.0))), uSeaN, uSeaS, iceWobble(here));
  vec3 ice = vec3(0.84, 0.91, 0.96) * (0.62 + 0.45 * max(dot(n, light), 0.0));
  color = mix(color, ice, frozen * 0.92);
  gl_FragColor = vec4(color, 1.0);
}
`;

export const ATMOSPHERE_FRAGMENT = /* glsl */ `
varying vec3 vNormal;
void main() {
  float glow = pow(max(0.52 - dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)), 0.0), 2.6);
  gl_FragColor = vec4(0.30, 0.62, 1.0, 1.0) * glow * 0.85;
}
`;

/** The marker that follows a place: a bright core, a ring and a soft glow. */
export const PIN_VERTEX = /* glsl */ `
uniform float uSize;
uniform float uPulse;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * (1.0 + 0.18 * uPulse);
}
`;

export const PIN_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uAppear;
uniform float uPulse;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.26, 0.18, d);
  float ring = smoothstep(0.62, 0.56, d) * smoothstep(0.40, 0.46, d);
  float glow = pow(max(1.0 - d, 0.0), 2.2) * (0.45 + 0.25 * uPulse);
  float alpha = clamp((core + ring * 0.85 + glow) * uAppear, 0.0, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core), alpha);
}
`;

/** The Sun: a hot disc, brighter in the middle, with a slow shimmer. */
export const SUN_FRAGMENT = /* glsl */ `
varying vec3 vNormal;
uniform float uTime;
void main() {
  vec3 n = normalize(vNormal);
  float facing = clamp(n.z, 0.0, 1.0);
  vec3 rim = vec3(1.0, 0.45, 0.10);
  vec3 mid = vec3(1.0, 0.72, 0.28);
  vec3 core = vec3(1.0, 0.86, 0.52);
  vec3 color = mix(rim, mid, smoothstep(0.0, 0.55, facing));
  color = mix(color, core, smoothstep(0.5, 1.0, facing));
  float shimmer = 0.5 + 0.5 * sin(n.x * 11.0 + uTime * 0.6) * sin(n.y * 9.0 - uTime * 0.45) * sin(n.z * 7.0 + uTime * 0.3);
  color *= 0.93 + 0.07 * shimmer;
  gl_FragColor = vec4(color, 1.0);
}
`;

export const SUN_GLOW_FRAGMENT = /* glsl */ `
varying vec3 vNormal;
uniform float uOpacity;
void main() {
  float glow = pow(max(0.62 - dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)), 0.0), 2.0);
  gl_FragColor = vec4(1.0, 0.62, 0.22, 1.0) * glow * 0.85 * uOpacity;
}
`;

/** A soft Milky Way: a bright thin band with dust, brighter toward one end, painted on a huge sphere. */
export const GALAXY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const GALAXY_FRAGMENT = /* glsl */ `
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  vec3 axis = normalize(vec3(0.78, 0.5, 0.37));
  // The band wanders a little, as the real one does.
  float b = dot(d, axis) + (fbm(d * 3.0) - 0.5) * 0.14;
  float thin = exp(-b * b * 30.0);
  float wide = exp(-b * b * 4.5);
  vec3 along = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
  float bulge = pow(max(dot(d, along), 0.0), 4.0);
  float clumps = fbm(d * 15.0);
  float lanes = smoothstep(0.46, 0.74, fbm(d * 8.0 + 3.0));
  float haze = 0.45 + fbm(d * 2.2);
  vec3 color = vec3(0.16, 0.22, 0.52) * wide * haze * 0.55;
  color += vec3(1.0, 0.82, 0.62) * thin * (0.25 + 1.0 * clumps) * (1.0 - 0.7 * lanes) * 0.55;
  color += vec3(1.0, 0.68, 0.38) * thin * bulge * (1.0 - 0.5 * lanes) * 0.8;
  float cloud = smoothstep(0.55, 0.82, fbm(d * 3.5 + 7.0)) * wide;
  color += vec3(0.50, 0.18, 0.58) * cloud * 0.28;
  color += vec3(0.10, 0.34, 0.62) * smoothstep(0.58, 0.85, fbm(d * 4.0 + 19.0)) * wide * 0.2;
  gl_FragColor = vec4(min(color, vec3(1.0)) * 0.9, 1.0);
}
`;

/** The other planets: lit from the Sun (at the middle of the scene), with optional stripes. */
export const PLANET_VERTEX = /* glsl */ `
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const PLANET_FRAGMENT = /* glsl */ `
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocal;
uniform vec3 uColor;
uniform float uBands;
void main() {
  vec3 toSun = normalize(-vWorldPos);
  float lit = max(dot(normalize(vWorldNormal), toSun), 0.0);
  vec3 color = uColor;
  if (uBands > 0.5) {
    float stripe = 0.5 + 0.5 * sin(vLocal.y * uBands * 2.2 + sin(vLocal.x * 3.0) * 0.4);
    color *= 0.82 + 0.28 * stripe;
  }
  gl_FragColor = vec4(color * (0.10 + 0.95 * lit), 1.0);
}
`;

export const RING_FRAGMENT = /* glsl */ `
varying vec3 vLocal;
uniform float uOpacity;
void main() {
  float r = length(vLocal.xy);
  float groove = 0.5 + 0.5 * sin(r * 40.0);
  gl_FragColor = vec4(vec3(0.82, 0.74, 0.58) * (0.7 + 0.3 * groove), 0.55 * uOpacity);
}
`;
