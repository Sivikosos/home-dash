/**
 * THE WATCH's calendar read (client/src/wall/watch, AGENTS.md § 7).
 *
 * The idle page's Weasley-style clock decides where everyone is, and which
 * three calendar places earn the dial's spare hours, from the events of the
 * next fortnight. The wall panel's calendar block already carries today; this
 * lane adds `watch`: every event from now through `WATCH_DAYS` ahead that is
 * not over yet, soonest first, capped at `WATCH_MAX_EVENTS`.
 *
 * Read only, nothing stored: the panel field is derived from the mirror (and
 * the demo provider's in-memory events), so there is no migration, no route
 * and nothing for the export.
 */
import type { DB } from '../../db.ts';
import { dayOf, shiftDay, tz } from './time.ts';
import type { CalendarEvent } from './types.ts';
import { eventsBetween } from './view.ts';

export const READY: boolean = true;

/** Mirrors `LOOKAHEAD_DAYS` in client/src/wall/watch/places.ts. */
export const WATCH_DAYS = 14;
/** Enough for a busy fortnight; the panel stays small. */
export const WATCH_MAX_EVENTS = 80;

/** Whether an event still matters at `at`: a timed one not yet ended, an all-day one not yet past. */
function notOver(event: CalendarEvent, at: number, today: string): boolean {
  if (event.all_day) return !!event.end_date && event.end_date > today;
  return Date.parse(event.end ?? '') > at;
}

/**
 * The watch's events. `merge` folds in the demo provider's events (the
 * module's own `mergeDemoEvents`), so the demo house's watch moves too.
 */
export function panelWatch(
  db: DB,
  at: number,
  viewerId: string | null,
  merge: (view: { events: CalendarEvent[] }, from: string, to: string) => { events: CalendarEvent[] },
): CalendarEvent[] {
  const zone = tz();
  const from = dayOf(at, zone);
  const to = shiftDay(from, WATCH_DAYS - 1);
  const { events } = merge({ events: eventsBetween(db, from, to, zone, viewerId) }, from, to);
  return events
    .filter((event) => notOver(event, at, from))
    .sort((a, b) => (a.start ?? a.start_date ?? '').localeCompare(b.start ?? b.start_date ?? ''))
    .slice(0, WATCH_MAX_EVENTS);
}
