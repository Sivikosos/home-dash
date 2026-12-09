/**
 * THE WATCH — what place an event is.
 *
 * Every calendar event lands in exactly one of three buckets:
 *   1. a FIXED place (`places.ts`), because its title — or failing that its
 *      location — contains one of that place's words;
 *   2. a DYNAMIC place, named by the event itself ("Piano Lesson"), when it is
 *      a timed event that fits no fixed place (`slots.ts` decides which three
 *      of those get a spot on the dial);
 *   3. nowhere: an all-day event that fits no fixed place ("Maya's Birthday",
 *      "Taco Night") moves nobody's hand.
 *
 * Names never reach the dial. A family member's name is taken out of a title
 * (`people/match.ts` names them); so is anyone else's possessive name ("Nora's
 * Art Club" → "Art Club"). A title that is ONLY about someone outside the family
 * — "Eli's", "At Eli's", "Bei Eli", "Maya at Eli's" — is a visit: Friends.
 *
 * Pure functions only: no React, no clock, no network.
 */
import type { CalendarEvent } from '../../api.ts';
import { NO_FACE_WORDS, type NamedPerson } from '../people/match.ts';
import { DYNAMIC_LABEL_MAX, FIXED_PLACES, MATCH_ORDER, type FixedPlaceId } from './places.ts';

/** The calendar event fields the watch reads. */
export type WatchEvent = Pick<
  CalendarEvent,
  'id' | 'feed' | 'title' | 'location' | 'all_day' | 'start' | 'end' | 'start_date' | 'end_date'
>;

export type ClassifyContext = {
  /** The house's own name ("The Burrow"): an event located there is at Home. */
  houseName?: string | null;
  /** The family: their names are taken out of a title before deciding it is only about someone else. */
  people?: readonly NamedPerson[];
};

/** The first fixed place (in `MATCH_ORDER`) whose words stand in `text`, or null. */
export function matchFixed(text: string | null | undefined): FixedPlaceId | null {
  if (!text) return null;
  for (const id of MATCH_ORDER) {
    const place = FIXED_PLACES.find((candidate) => candidate.id === id);
    if (place?.patterns.some((pattern) => pattern.test(text))) return id;
  }
  return null;
}

/** Work-calendar events are Work, unless the title says they take the person somewhere else. */
const LEAVES_WORK: readonly FixedPlaceId[] = ['doctors', 'away', 'commute'];

/**
 * The fixed place an event is at, or null when it fits none.
 *
 * Order: the title's words; then "the title is only someone else's name"
 * (Friends); then the location's words; then "the location names the house"
 * (Home). A work-calendar event is Work unless its title says otherwise.
 */
export function classifyEvent(event: WatchEvent, context: ClassifyContext = {}): FixedPlaceId | null {
  const byTitle = matchFixed(event.title);
  if (event.feed === 'work') return byTitle && LEAVES_WORK.includes(byTitle) ? byTitle : 'work';
  if (byTitle) return byTitle;
  if (onlyAboutSomeoneElse(event.title, context.people ?? [])) return 'friends';
  const byLocation = matchFixed(event.location);
  if (byLocation) return byLocation;
  const house = context.houseName?.trim().toLocaleLowerCase();
  if (house && event.location?.toLocaleLowerCase().includes(house)) return 'home';
  return null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Words left dangling at either end once the people are taken out of a title. */
const DANGLING = new Set([
  'and', 'und', '&', '+', 'with', 'mit', 'for', 'für', 'at', 'bei', 'zu', 'to', 'von', 'visit', 'visiting', 'besuch',
  '-', '–', '—', ':', '·', ',', '/',
]);

/** Someone's possessive name, family or not: a capitalised word ending in 's, ’s or a bare apostrophe ("James'"). */
const POSSESSIVE_NAME = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}-]*(?:'s|’s|'|’)(?![\p{L}\p{N}])/gu;
/**
 * A visit written without a possessive, one capitalised name last: "Bei Eli", "Maya at Eli", "Visiting Joe".
 * No `i` flag: under it \p{Lu} would match lowercase letters too, and the name must be capitalised.
 */
const AT_SOMEONE = /(?<![\p{L}\p{N}])(?:[Aa]t|[Bb]ei|[Zz]u|[Vv]isit|[Vv]isiting|[Bb]esuch bei)\s+(\p{Lu}[\p{L}-]*)\s*$/u;

/**
 * A title with the people taken out. `outsider` says whether a name that is
 * not the family's was among them; `words` is what is left, without the small
 * words a name leaves dangling.
 */
function withoutPeople(raw: string | null | undefined, people: readonly NamedPerson[]): { words: string[]; outsider: boolean } {
  const names = [...people.flatMap((person) => person.names), ...NO_FACE_WORDS]
    .map((name) => name.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  let text = (raw ?? '').normalize('NFC');
  for (const name of names) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?:'s|’s|s'|s|'|’)?(?![\\p{L}\\p{N}])`, 'giu');
    text = text.replace(pattern, ' ');
  }
  let outsider = false;
  text = text.replace(POSSESSIVE_NAME, () => { outsider = true; return ' '; });
  const visit = AT_SOMEONE.exec(text);
  if (visit && visit[1] && !matchFixed(visit[1])) {
    outsider = true;
    text = text.slice(0, visit.index) + visit[0].replace(visit[1], ' ');
  }
  const words = text.replace(/[()[\]"„“”]/g, ' ').split(/\s+/).filter(Boolean);
  while (words.length && DANGLING.has(words[0]!.toLocaleLowerCase())) words.shift();
  while (words.length && DANGLING.has(words[words.length - 1]!.toLocaleLowerCase())) words.pop();
  return { words, outsider };
}

/** True when a title is only a visit to someone outside the family ("Eli's", "At Eli's", "Maya bei Eli"). */
export function onlyAboutSomeoneElse(title: string, people: readonly NamedPerson[]): boolean {
  const { words, outsider } = withoutPeople(title, people);
  return outsider && words.length === 0;
}

/** Shorten to whole words within `max` characters; one over-long word is cut with an ellipsis. */
function shorten(text: string, max: number): string {
  const words = text.split(' ').filter(Boolean);
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > max) break;
    out = next;
  }
  if (!out && words[0]) out = `${words[0].slice(0, max - 1)}…`;
  return out;
}

/**
 * The words a dynamic place is printed with: the event's title without any
 * names in it ("Maya's Piano Lesson" → "Piano", "Nora's Art Club" → "Art Club",
 * "Majas Klavier" → "Klavier"), cut to whole words that fit one sector. A title
 * that is only names falls back to the location's first part.
 */
export function dynamicLabel(event: Pick<WatchEvent, 'title' | 'location'>, people: readonly NamedPerson[]): string {
  const clean = (raw: string | null | undefined) => shorten(withoutPeople(raw, people).words.join(' '), DYNAMIC_LABEL_MAX);
  // A dynamic place must never read like a fixed one ("Family Board Game Night" is not Family).
  const fixedWords = new Set(FIXED_PLACES.map((place) => place.label.toLocaleLowerCase()));
  const usable = (label: string) => (label && !fixedWords.has(label.toLocaleLowerCase()) ? label : '');
  const fromTitle = clean(event.title);
  const label = usable(fromTitle) || usable(clean(event.location?.split(',')[0]))
    || usable(shorten(event.title.trim(), DYNAMIC_LABEL_MAX)) || (fromTitle ? `${fromTitle}…` : '');
  return label ? label.charAt(0).toLocaleUpperCase() + label.slice(1) : '';
}

/** Two events share a dynamic place when their labels read the same, case aside. */
export function labelKey(label: string): string {
  return `dyn:${label.toLocaleLowerCase()}`;
}
