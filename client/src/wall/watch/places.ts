/**
 * THE WATCH — the dial's places (the Weasley-style "where is everyone" clock).
 *
 * The dial has twelve hour positions. Nine of them are FIXED places that never
 * move; three are DYNAMIC places the watch fills from the family calendar.
 *
 *   hour  place          why there
 *   ────  ─────────────  ───────────────────────────────────────────────
 *    12   Home           the three most-used places sit as far apart as
 *     4   Work           the dial allows (12 · 4 · 8), so the hands that
 *     8   School         matter most never crowd each other
 *     1   ◇ dynamic 1    the three calendar places, also as far apart as
 *     5   ◇ dynamic 2    possible (1 · 5 · 9)
 *     9   ◇ dynamic 3
 *     2   Commute        between Home and Work: on the way
 *     3   Doctors
 *     6   Away           opposite Home
 *     7   Friends
 *    10   Family
 *    11   Sports
 *
 * Change a fixed place's hour or words here and nowhere else. The keyword
 * patterns are what `classify.ts` matches an event's title (then location)
 * against; English and German are both listed because the house speaks both.
 */

/** A fixed place's id. `home` is also where anyone without a current event is. */
export type FixedPlaceId =
  | 'home' | 'work' | 'school' | 'commute' | 'doctors' | 'friends' | 'family' | 'sports' | 'away';

export type FixedPlace = {
  id: FixedPlaceId;
  /** The word printed on the dial's parchment ring. */
  label: string;
  /** 1–12, where the label sits and the hands point. */
  hour: number;
  /** What an event's title or location must contain to be here. Empty: only reached by rule (home, commute). */
  patterns: readonly RegExp[];
};

/** A whole word, any case, Unicode-aware ("work" in "Work call", never in "homework"). */
const word = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'iu');
/**
 * A word that may also stand at either END of a German compound, any case:
 * "arzt" in "Kinderarzt" and "Arzttermin", "schule" in "Grundschule". Never in
 * the middle of a word ("tanz" is not in "Distanzen"). It does find "sport" in
 * "Transport" — a rare enough title on a family calendar.
 */
const stem = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${s}|${s}(?![\\p{L}\\p{N}])`, 'iu');
/** A word that may only START a compound ("Reitstunde", never "vorbereiten"). */
const starts = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${s}`, 'iu');

export const FIXED_PLACES: readonly FixedPlace[] = [
  { id: 'home', label: 'Home', hour: 12, patterns: [word('home'), word('zuhause'), word('daheim'), word('zu hause'), word('living room'), word('kitchen'), word('backyard'), stem('wohnzimmer'), stem('küche')] },
  { id: 'commute', label: 'Commute', hour: 2, patterns: [word('commute'), word('pendeln'), word('drive'), word('fahrt'), word('pick ?up'), word('abholen'), word('drop ?off'), word('bringen')] },
  { id: 'doctors', label: 'Doctors', hour: 3, patterns: [word('doctor'), word('dr\\.?'), word('dentist'), word('orthodontist'), word('hospital'), word('clinic'), word('pediatrician'), word('checkup'), word('vaccination'), stem('arzt'), stem('ärztin'), stem('praxis'), stem('klinik'), stem('krankenhaus'), stem('impf'), stem('physio')] },
  { id: 'work', label: 'Work', hour: 4, patterns: [word('work'), word('office'), word('meeting'), word('shift'), stem('büro'), stem('arbeit'), stem('schicht'), word('dienst')] },
  { id: 'away', label: 'Away', hour: 6, patterns: [word('trip'), word('vacation'), word('holiday'), word('travel'), word('flight'), word('hotel'), word('camping'), stem('urlaub'), stem('reise'), stem('flug'), stem('ausflug'), word('ferien')] },
  { id: 'friends', label: 'Friends', hour: 7, patterns: [word('playdate'), word('sleepover'), word('friends?'), word('party'), stem('freund'), stem('übernachtung'), stem('party'), word('besuch bei')] },
  { id: 'school', label: 'School', hour: 8, patterns: [word('school'), word('kindergarten'), word('daycare'), word('preschool'), stem('schule'), word('kita'), word('hort'), word('unterricht'), word('elternabend')] },
  { id: 'family', label: 'Family', hour: 10, patterns: [word('grandma'), word('grandpa'), word('granny'), word('nana'), word('grandparents'), word('aunt'), word('uncle'), word('cousins?'), word('in-laws'), word('oma'), word('opa'), stem('großeltern'), word('tante'), word('onkel'), stem('cousin'), stem('schwieger')] },
  { id: 'sports', label: 'Sports', hour: 11, patterns: [word('soccer'), word('football'), word('swim(ming)?'), word('gym'), word('tennis'), word('basketball'), word('hockey'), word('ballet'), word('dance'), word('judo'), word('karate'), word('climbing'), word('riding'), word('yoga'), word('pilates'), stem('fußball'), stem('training'), stem('schwimm'), stem('turnen'), stem('tanz'), stem('sport'), starts('reit'), stem('klettern'), stem('handball'), stem('volleyball')] },
];

/** Hours the three dynamic places take, in the order they are filled: soonest event first. */
export const DYNAMIC_HOURS = [1, 5, 9] as const;

/**
 * When two fixed places' patterns both match, the first in this list wins.
 * Specific beats general: "Dr. appointment after school" is Doctors, and
 * "Soccer at school" is Sports. Home and Commute are last because their
 * words ("drive", "home") turn up inside other plans.
 */
export const MATCH_ORDER: readonly FixedPlaceId[] = [
  'doctors', 'sports', 'school', 'work', 'family', 'friends', 'away', 'commute', 'home',
];

/** Minutes before a timed event elsewhere that its people are shown on Commute. */
export const COMMUTE_BEFORE_MIN = 30;
/** Minutes after a timed event elsewhere that its people are still shown on Commute. */
export const COMMUTE_AFTER_MIN = 15;
/** How far ahead the server sends events for the watch, and the dynamic places look. */
export const LOOKAHEAD_DAYS = 14;
/** The longest dynamic label printed on the dial, in characters (it must fit one 30° sector). */
export const DYNAMIC_LABEL_MAX = 11;

export function fixedPlace(id: FixedPlaceId): FixedPlace {
  return FIXED_PLACES.find((place) => place.id === id)!;
}
