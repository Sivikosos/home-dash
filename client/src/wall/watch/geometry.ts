/**
 * THE WATCH — where things sit on the artwork.
 *
 * Every picture in `client/public/wall/watch/` is a square, exported aligned
 * from `var/aligned/` (1600 × 1600 source, served at 1200 × 1200 WebP): the
 * dial's centre and every hand's pivot sit exactly at the middle of the
 * square. So each layer is stacked full-size and turned about its centre —
 * nothing is positioned by hand. All lengths below are in the 1600-unit
 * ART space the source files were drawn in; the dial's SVG uses the same
 * viewBox, so they never need converting.
 *
 * Unturned, a time hand's tip points to 12; a person hand's spire points to
 * 12 and its spoon bowl (where the photo goes) points to 6. The SPIRE is what
 * points at a person's place; the bowl with their face sits opposite it.
 */
import { HOUSE_TZ } from '../home/header.ts';
import type { Whereabout } from './whereabouts.ts';

export const ART = 1600;
export const CENTER = ART / 2;

/**
 * The middle of the clear parchment band the place names are printed in, measured on clock_base.png:
 * the inner brass line ends at r ≈ 420 and the tick-mark band begins at r ≈ 504, so (420 + 504) / 2.
 * Labels are drawn with dominant-baseline central, so this is where the middle of each word sits.
 */
export const LABEL_RADIUS = 462;
/** Place-name size in art units (≈ 22 px at the ~750 px dial the idle page draws; the wall's floor is 20 px). */
export const LABEL_SIZE = 46;
/**
 * The widest a label may print, in art units. One 30° sector of the ring at LABEL_RADIUS is
 * 2π·462/12 ≈ 242; keeping each name to 200 leaves at least ~40 units (≈ 19 px) between neighbours.
 */
export const LABEL_MAX_WIDTH = 200;

const BASE = '/wall/watch';
export const DIAL_SRC = `${BASE}/dial.webp`;
/** From var/aligned/: hour = zeiger_skinny_klein, minute = zeiger_skinny_gross, second = zeiger_uhr_gross. */
export const TIME_HANDS = {
  hour: `${BASE}/hand-hour.webp`,
  minute: `${BASE}/hand-minute.webp`,
  second: `${BASE}/hand-second.webp`,
} as const;

export type HandSize = 'large' | 'medium' | 'small';

/** The spoon's inner oval, measured on the aligned source: centre y (below the pivot) and radii, art units. */
export type Bowl = { cy: number; rx: number; ry: number };

export const PERSON_HANDS: Record<HandSize, { src: string; bowl: Bowl }> = {
  large: { src: `${BASE}/person-large.webp`, bowl: { cy: 1112, rx: 39, ry: 62 } },
  medium: { src: `${BASE}/person-medium.webp`, bowl: { cy: 1052, rx: 35, ry: 52 } },
  small: { src: `${BASE}/person-small.webp`, bowl: { cy: 991, rx: 31, ry: 46 } },
};

/** People sharing a place get different lengths, so their photos stack outward instead of overlapping. */
export const SIZE_ORDER: readonly HandSize[] = ['large', 'medium', 'small'];
/** Degrees between neighbouring hands that point at the same place. */
export const FAN_STEP_DEG = 7;

/** Degrees clockwise from 12 for an hour position 1–12. */
export function hourAngle(hour: number): number {
  return (hour % 12) * 30;
}

export type PlacedHand = { personId: string; size: HandSize; angle: number };

/**
 * One hand per person. People at the same place, in family order, take the
 * sizes large → medium → small (then around again) and fan out evenly either
 * side of the place's hour, so every face stays visible.
 */
export function placeHands(people: readonly Whereabout[]): PlacedHand[] {
  const byPlace = new Map<string, Whereabout[]>();
  for (const person of people) byPlace.set(person.key, [...(byPlace.get(person.key) ?? []), person]);
  const out: PlacedHand[] = [];
  for (const group of byPlace.values()) {
    const mid = (group.length - 1) / 2;
    group.forEach((person, index) => {
      out.push({
        personId: person.personId,
        size: SIZE_ORDER[index % SIZE_ORDER.length]!,
        angle: hourAngle(person.hour) + (index - mid) * FAN_STEP_DEG,
      });
    });
  }
  const order = new Map(people.map((person, index) => [person.personId, index]));
  return out.sort((a, b) => order.get(a.personId)! - order.get(b.personId)!);
}

const clockParts = new Map<string, Intl.DateTimeFormat>();

/** The time hands' angles (degrees clockwise from 12) in the house's zone. Hour and minute sweep smoothly. */
export function clockAngles(now: Date, timeZone: string = HOUSE_TZ): { hour: number; minute: number; second: number } {
  let format = clockParts.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
    clockParts.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(now).map((part) => [part.type, part.value]));
  const h = Number(parts.hour) % 12;
  const m = Number(parts.minute);
  const s = Number(parts.second);
  return { hour: (h + m / 60) * 30, minute: (m + s / 60) * 6, second: s * 6 };
}

/**
 * The arc a place name is printed along, centred on its hour. Names in the
 * lower half run counter-clockwise so they read left-to-right, not upside down.
 */
export function labelArc(hour: number, radius = LABEL_RADIUS, spanDeg = 40): { d: string; flipped: boolean } {
  const angle = hourAngle(hour);
  const flipped = angle > 90 && angle < 270;
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return `${(CENTER + radius * Math.sin(rad)).toFixed(1)} ${(CENTER - radius * Math.cos(rad)).toFixed(1)}`;
  };
  const from = flipped ? angle + spanDeg : angle - spanDeg;
  const to = flipped ? angle - spanDeg : angle + spanDeg;
  return { d: `M ${point(from)} A ${radius} ${radius} 0 0 ${flipped ? 0 : 1} ${point(to)}`, flipped };
}
