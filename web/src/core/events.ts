import { EVENTS, type HistoryEvent } from '../content/events';

/** How far (Myr) from an event the caption stays on screen. */
export const EVENT_WINDOW = 12;

/** The event closest to `age`, if one is within the window. */
export function eventAt(age: number, events: readonly HistoryEvent[] = EVENTS): HistoryEvent | null {
  let best: HistoryEvent | null = null;
  let bestDistance = Infinity;
  for (const event of events) {
    const distance = Math.abs(event.age - age);
    if (distance <= EVENT_WINDOW && distance < bestDistance) {
      best = event;
      bestDistance = distance;
    }
  }
  return best;
}

/** "250 million years ago", "1 billion years ago", "Today". */
export function formatAge(age: number): string {
  const rounded = Math.round(age);
  if (rounded <= 0) return 'Today';
  if (rounded >= 1000) {
    const billions = rounded / 1000;
    return `${Number.isInteger(billions) ? billions : billions.toFixed(1)} billion years ago`;
  }
  return `${rounded} million years ago`;
}
