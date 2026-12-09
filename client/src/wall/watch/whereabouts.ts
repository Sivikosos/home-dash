/**
 * THE WATCH — where everyone is, right now.
 *
 * `watchState` is the one function the dial draws from. Given the upcoming
 * events, the family and the moment, it answers:
 *   - `dial`: the twelve places around the ring (nine fixed, three dynamic or open);
 *   - `people`: where each person's hand points, and why.
 *
 * Whose an event is follows the rest of the wall (`people/match.ts`): the
 * people its title names, the work calendar's person for a work event, and
 * the whole family when it names no one.
 *
 * Where a person is, in order:
 *   1. inside a timed event now → that event's place (the latest-started one
 *      if several overlap; a dynamic place with no free hour → Away);
 *   2. inside an all-day event that fits a fixed place (a trip) → that place;
 *   3. within `COMMUTE_BEFORE_MIN` before, or `COMMUTE_AFTER_MIN` after, a
 *      timed event away from home → Commute;
 *   4. otherwise → Home.
 */
import { eventFaces, type NamedPerson } from '../people/match.ts';
import { classifyEvent, dynamicLabel, labelKey, type WatchEvent } from './classify.ts';
import {
  COMMUTE_AFTER_MIN, COMMUTE_BEFORE_MIN, DYNAMIC_HOURS, FIXED_PLACES, fixedPlace, type FixedPlaceId,
} from './places.ts';
import { assignSlotHours, pickDynamicPlaces, type DynamicCandidate } from './slots.ts';

export type WatchPerson = NamedPerson & { name: string };

/** One of the twelve places on the ring. `open` is a dynamic hour nothing on the calendar needs. */
export type DialPlace = { hour: number; key: string; label: string; kind: 'fixed' | 'dynamic' | 'open' };

/** Where one person's hand points. `why` is the event that put them there, or null for Home. */
export type Whereabout = { personId: string; key: string; label: string; hour: number; why: string | null };

export type WatchState = {
  dial: DialPlace[];
  people: Whereabout[];
  /** The dynamic places' hours, to hand back next time so they stay put (`assignSlotHours`). */
  slots: Map<string, number>;
};

export type WatchInput = {
  events: readonly WatchEvent[];
  people: readonly WatchPerson[];
  /** The moment, epoch ms. */
  now: number;
  /** The house's calendar day of `now`, YYYY-MM-DD (all-day events are matched by it). */
  today: string;
  houseName?: string | null;
  /** Whose work calendar the `work` feed is, or null. */
  workPersonId?: string | null;
  /** Last answer's `slots`, so the dynamic places keep their hours. */
  previousSlots?: ReadonlyMap<string, number>;
};

const MIN = 60_000;

/** An event with everything the watch decided about it. */
type Read = {
  event: WatchEvent;
  who: readonly string[];
  fixed: FixedPlaceId | null;
  key: string;
  label: string;
  start: number;
  end: number;
};

function readEvents(input: WatchInput): Read[] {
  const everyone = input.people.map((person) => person.id);
  const context = { houseName: input.houseName, people: input.people };
  return input.events.map((event) => {
    const work = event.feed === 'work' ? input.workPersonId ?? null : null;
    const faces = eventFaces(event.title, input.people, work);
    const who = faces.kind === 'people' ? faces.ids : everyone;
    const fixed = classifyEvent(event, context);
    const label = fixed ? fixedPlace(fixed).label : dynamicLabel(event, input.people);
    const key = fixed ?? labelKey(label);
    const start = event.all_day ? Number.NaN : Date.parse(event.start ?? '');
    const end = event.all_day ? Number.NaN : Date.parse(event.end ?? '');
    return { event, who, fixed, key, label, start, end };
  });
}

const allDayCovers = (event: WatchEvent, today: string) =>
  event.all_day && !!event.start_date && !!event.end_date && event.start_date <= today && today < event.end_date;

export function watchState(input: WatchInput): WatchState {
  const reads = readEvents(input);
  const timed = reads.filter((read) => !read.event.all_day && Number.isFinite(read.start) && Number.isFinite(read.end));

  // The three dynamic places: unclassified timed events, soonest first, distinct by label.
  const candidates: DynamicCandidate[] = timed
    .filter((read) => !read.fixed && read.label)
    .map(({ key, label, start, end }) => ({ key, label, start, end }));
  const picked = pickDynamicPlaces(candidates, input.now);
  const slots = assignSlotHours(picked.map((place) => place.key), input.previousSlots);

  const dial: DialPlace[] = FIXED_PLACES.map((place) => ({ hour: place.hour, key: place.id, label: place.label, kind: 'fixed' as const }));
  for (const hour of DYNAMIC_HOURS) {
    const key = [...slots.entries()].find(([, at]) => at === hour)?.[0];
    const place = key ? picked.find((candidate) => candidate.key === key) : undefined;
    dial.push(place ? { hour, key: place.key, label: place.label, kind: 'dynamic' } : { hour, key: `open:${hour}`, label: '', kind: 'open' });
  }
  dial.sort((a, b) => a.hour - b.hour);

  const at = (key: string, why: string | null, personId: string): Whereabout => {
    const place = dial.find((candidate) => candidate.key === key);
    if (place) return { personId, key, label: place.label, hour: place.hour, why };
    const away = fixedPlace('away');
    return { personId, key: away.id, label: away.label, hour: away.hour, why };
  };

  const people = input.people.map((person): Whereabout => {
    const mine = reads.filter((read) => read.who.includes(person.id));
    const now = input.now;

    const inside = mine
      .filter((read) => !read.event.all_day && read.start <= now && now < read.end)
      .sort((a, b) => b.start - a.start)[0];
    if (inside) return at(inside.key, inside.event.id, person.id);

    const allDay = mine.find((read) => read.fixed && allDayCovers(read.event, input.today));
    if (allDay) return at(allDay.key, allDay.event.id, person.id);

    const travelling = mine.find((read) => !read.event.all_day && read.fixed !== 'home' && (
      (read.start > now && read.start - now <= COMMUTE_BEFORE_MIN * MIN)
      || (read.end <= now && now - read.end <= COMMUTE_AFTER_MIN * MIN)
    ));
    if (travelling) return at('commute', travelling.event.id, person.id);

    return at('home', null, person.id);
  });

  return { dial, people, slots };
}
