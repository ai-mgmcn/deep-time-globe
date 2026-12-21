/** Small helpers for points on the globe. Angles are radians unless the name says otherwise. */

export const EARTH_RADIUS_KM = 6371;

export type Vec3 = [number, number, number];

export interface LonLat {
  lon: number;
  lat: number;
}

const DEG = Math.PI / 180;

/** Unit vector in three.js axes: lon 0 faces +z, lon 90 east faces +x, north is +y. */
export function lonLatToVec(lonDeg: number, latDeg: number): Vec3 {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const c = Math.cos(lat);
  return [c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)];
}

/** Unit vector for a point given in radians (the form the orbit and trackers use). */
export function lonLatRadToVec(point: LonLat): Vec3 {
  const c = Math.cos(point.lat);
  return [c * Math.sin(point.lon), Math.sin(point.lat), c * Math.cos(point.lon)];
}

export function vecToLonLat(x: number, y: number, z: number): LonLat {
  const length = Math.hypot(x, y, z) || 1;
  return { lon: Math.atan2(x, z), lat: Math.asin(Math.min(Math.max(y / length, -1), 1)) };
}

/** Distance over the surface between two places, in kilometres. */
export function distanceKm(a: LonLat, b: LonLat): number {
  const [ax, ay, az] = lonLatToVec(a.lon / DEG, a.lat / DEG);
  const [bx, by, bz] = lonLatToVec(b.lon / DEG, b.lat / DEG);
  const dot = Math.min(Math.max(ax * bx + ay * by + az * bz, -1), 1);
  return Math.acos(dot) * EARTH_RADIUS_KM;
}

/** "19° S", "42° N", or "0°" close to the equator. */
export function formatLatitude(lat: number): string {
  const degrees = Math.round(Math.abs(lat) / DEG);
  if (degrees === 0) return '0°';
  return `${degrees}° ${lat > 0 ? 'N' : 'S'}`;
}

/** "about 38° south of the equator", in plain words. */
export function describeLatitude(lat: number): string {
  const degrees = Math.round(Math.abs(lat) / DEG);
  if (degrees === 0) return 'right on the equator';
  if (degrees >= 88) return `at the ${lat > 0 ? 'North' : 'South'} Pole`;
  return `about ${degrees}° ${lat > 0 ? 'north' : 'south'} of the equator`;
}

/** Rounds a distance to something readable: 480 km, 5,200 km. */
export function formatDistance(km: number): string {
  if (km < 50) return 'about the same spot';
  const rounded = km < 1000 ? Math.round(km / 10) * 10 : Math.round(km / 100) * 100;
  return `${rounded.toLocaleString('en-US')} km`;
}
