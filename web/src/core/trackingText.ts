import { describeLatitude, distanceKm, formatDistance, type LonLat } from './geo';

export interface SpotInfo {
  /** Stable number of the spot, for removing it. */
  id: number;
  /** "Spot 3": a spot has no name, only a number. */
  label: string;
  /** Where it was, in plain words. */
  where: string;
  /** How far that is from where it is today; empty when looking at today. */
  moved: string;
}

/** The words shown for one followed spot. */
export function describeSpot(id: number, then: LonLat, today: LonLat, age: number): SpotInfo {
  const atToday = age < 1;
  const where = describeLatitude(then.lat);
  const km = distanceKm(then, today);
  return {
    id,
    label: `Spot ${id}`,
    where: atToday ? 'Where it is today' : where.charAt(0).toUpperCase() + where.slice(1),
    // formatDistance says "about the same spot" for a tiny distance, which reads badly after "from".
    moved: atToday ? '' : km < 50 ? 'About the same spot as today' : `${formatDistance(km)} from where it is today`,
  };
}
