/**
 * THE WATCH — the three dynamic places.
 *
 * The rule: look at every family member's upcoming calendar (the server sends
 * the next `LOOKAHEAD_DAYS`), skip every event a fixed place already covers,
 * and give the dial's three spare hours (1 · 5 · 9) to the next three distinct
 * places that are left, soonest first. An event happening right now is always
 * among the soonest, so whoever is at a dynamic place has a spot to point at.
 *
 * Stability: the dial must not shuffle every time an event ends. A place that
 * was already on the dial keeps its hour; only a freed hour takes a new place.
 */
import { DYNAMIC_HOURS } from './places.ts';

/** One candidate: its key (`labelKey`), its printed words, and when it starts (epoch ms). */
export type DynamicCandidate = { key: string; label: string; start: number; end: number };

/** The next three distinct dynamic places that are not over at `now`, soonest first. */
export function pickDynamicPlaces(candidates: readonly DynamicCandidate[], now: number): DynamicCandidate[] {
  const upcoming = candidates
    .filter((candidate) => candidate.end > now)
    .sort((a, b) => a.start - b.start || a.label.localeCompare(b.label));
  const picked: DynamicCandidate[] = [];
  for (const candidate of upcoming) {
    if (picked.some((kept) => kept.key === candidate.key)) continue;
    picked.push(candidate);
    if (picked.length === DYNAMIC_HOURS.length) break;
  }
  return picked;
}

/**
 * Which hour each picked place takes. Places that held an hour last time keep
 * it; the rest fill the free hours in `DYNAMIC_HOURS` order (1, then 5, then 9).
 */
export function assignSlotHours(keys: readonly string[], previous: ReadonlyMap<string, number> = new Map()): Map<string, number> {
  const out = new Map<string, number>();
  for (const key of keys) {
    const hour = previous.get(key);
    if (hour !== undefined && (DYNAMIC_HOURS as readonly number[]).includes(hour)) out.set(key, hour);
  }
  const free = DYNAMIC_HOURS.filter((hour) => ![...out.values()].includes(hour));
  for (const key of keys) {
    if (out.has(key)) continue;
    const hour = free.shift();
    if (hour === undefined) break;
    out.set(key, hour);
  }
  return out;
}
