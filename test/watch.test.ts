import { describe, expect, test } from 'bun:test';
import { classifyEvent, dynamicLabel, labelKey, type WatchEvent } from '../client/src/wall/watch/classify.ts';
import { clockAngles, labelArc, placeHands } from '../client/src/wall/watch/geometry.ts';
import { DYNAMIC_HOURS, FIXED_PLACES } from '../client/src/wall/watch/places.ts';
import { assignSlotHours, pickDynamicPlaces } from '../client/src/wall/watch/slots.ts';
import { watchState, type WatchPerson } from '../client/src/wall/watch/whereabouts.ts';

const PEOPLE: WatchPerson[] = [
  { id: 'alex', name: 'Alex', names: ['Alex'] },
  { id: 'sam', name: 'Sam', names: ['Sam'] },
  { id: 'maya', name: 'Maya', names: ['Maya'] },
  { id: 'leo', name: 'Leo', names: ['Leo'] },
];

const NOW = Date.parse('2026-12-09T14:00:00Z');
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

let n = 0;
function timed(title: string, from: number, to: number, extra: Partial<WatchEvent> = {}): WatchEvent {
  return {
    id: `family:${++n}`, feed: 'family', title, location: null, all_day: false,
    start: iso(NOW + from * H), end: iso(NOW + to * H), start_date: null, end_date: null, ...extra,
  };
}
function allDay(title: string, start: string, end: string): WatchEvent {
  return { id: `family:${++n}`, feed: 'family', title, location: null, all_day: true, start: null, end: null, start_date: start, end_date: end };
}
const state = (events: WatchEvent[], extra: Partial<Parameters<typeof watchState>[0]> = {}) =>
  watchState({ events, people: PEOPLE, now: NOW, today: '2026-12-09', houseName: 'The Burrow', workPersonId: 'alex', ...extra });
const where = (s: ReturnType<typeof watchState>, id: string) => s.people.find((p) => p.personId === id)!;

describe('the dial', () => {
  test('home, work and school sit at 12, 4 and 8; the dynamic hours are 1, 5 and 9; twelve places, no hour twice', () => {
    const hour = (id: string) => FIXED_PLACES.find((place) => place.id === id)!.hour;
    expect([hour('home'), hour('work'), hour('school')]).toEqual([12, 4, 8]);
    expect([...DYNAMIC_HOURS]).toEqual([1, 5, 9]);
    const all = [...FIXED_PLACES.map((place) => place.hour), ...DYNAMIC_HOURS].sort((a, b) => a - b);
    expect(all).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test('an empty calendar draws nine fixed names, three open hours, and everyone at Home', () => {
    const s = state([]);
    expect(s.dial).toHaveLength(12);
    expect(s.dial.filter((place) => place.kind === 'open').map((place) => place.hour)).toEqual([1, 5, 9]);
    expect(s.people.every((person) => person.key === 'home' && person.hour === 12)).toBe(true);
  });
});

describe('classifying an event', () => {
  const c = (title: string, extra: Partial<WatchEvent> = {}) => classifyEvent(timed(title, 0, 1, extra), { houseName: 'The Burrow' });
  test('title words pick a fixed place, in English and German', () => {
    expect(c("Sam's Dentist Appointment")).toBe('doctors');
    expect(c('Kinderarzt Leo')).toBe('doctors');
    expect(c("Leo's Soccer Practice")).toBe('sports');
    expect(c('Fußballtraining')).toBe('sports');
    expect(c('Grundschule Elternabend')).toBe('school');
    expect(c('Weekend Camping Trip')).toBe('away');
    expect(c('Visit Grandma')).toBe('family');
    expect(c('Playdate with Ben')).toBe('friends');
  });
  test('words inside other words do not count', () => {
    expect(c('Homework club')).toBeNull();
    expect(c('Vorbereiten')).toBeNull();
  });
  test('the location decides when the title does not, and the house itself is Home', () => {
    expect(c('Check-up', { location: 'Valley Dental Praxis' })).toBe('doctors');
    expect(c('Pancakes', { location: 'The Burrow Kitchen' })).toBe('home');
  });
  test('a work-calendar event is Work unless it takes the person to the doctor, away or on the road', () => {
    expect(c('Architecture Review', { feed: 'work' })).toBe('work');
    expect(c('Team training', { feed: 'work' })).toBe('work');
    expect(c('Dr. Weber', { feed: 'work' })).toBe('doctors');
  });
  test('specific beats general: a doctor at school is Doctors', () => {
    expect(c('School doctor visit')).toBe('doctors');
  });
});

describe('dynamic labels', () => {
  test('people and possessives come out of the title; long titles keep whole words', () => {
    expect(dynamicLabel({ title: "Maya's Piano Lesson", location: null }, PEOPLE)).toBe('Piano');
    expect(dynamicLabel({ title: "Leo and Maya's Art Club", location: null }, PEOPLE)).toBe('Art Club');
    expect(dynamicLabel({ title: 'Mayas Klavier', location: null }, PEOPLE)).toBe('Klavier');
    expect(dynamicLabel({ title: 'Maya', location: 'Library, Main St' }, PEOPLE)).toBe('Library');
    expect(dynamicLabel({ title: 'Extraordinarilylong', location: null }, PEOPLE)).toBe('Extraordin…');
  });
  test('names of people outside the family never reach the dial either', () => {
    expect(dynamicLabel({ title: "Nora's Art Club", location: null }, PEOPLE)).toBe('Art Club');
    expect(dynamicLabel({ title: "Eli's Library Story Time", location: null }, PEOPLE)).toBe('Library');
    expect(dynamicLabel({ title: "Dinner at Luigi's", location: null }, PEOPLE)).toBe('Dinner');
  });
});

describe('a visit to someone outside the family is Friends', () => {
  const c = (title: string) => classifyEvent(timed(title, 0, 1), { houseName: 'The Burrow', people: PEOPLE });
  test('a title that is only someone else’s name, possessive or after at/bei/zu/visit', () => {
    expect(c("Eli's")).toBe('friends');
    expect(c("At Eli's")).toBe('friends');
    expect(c("Maya at Eli's")).toBe('friends');
    expect(c('Bei Eli')).toBe('friends');
    expect(c('Leo zu Jonas')).toBe('friends');
    expect(c("James'")).toBe('friends');
  });
  test('a name with an activity is that activity, and family names alone are not a visit', () => {
    expect(c("Nora's Art Club")).toBeNull();
    expect(c("Eli's Library Story Time")).toBeNull();
    expect(c("Maya's")).toBeNull();
    expect(c('Piano lesson')).toBeNull();
    expect(c("Eli's soccer")).toBe('sports');
  });
  test('the hand goes to Friends', () => {
    const s = state([timed("Maya at Eli's", -0.5, 1)]);
    expect(where(s, 'maya')).toMatchObject({ key: 'friends', hour: 7 });
    expect(where(s, 'sam').key).toBe('home');
  });
});

describe('the three dynamic places', () => {
  const cand = (label: string, start: number, end = start + 1) => ({ key: labelKey(label), label, start, end });
  test('the next three distinct places not yet over, soonest first', () => {
    const picked = pickDynamicPlaces([cand('Over', -5, -4), cand('Piano', 3), cand('Art', 1), cand('Piano', 2), cand('Choir', 4), cand('Chess', 5)], 0);
    expect(picked.map((place) => place.label)).toEqual(['Art', 'Piano', 'Choir']);
  });
  test('a place keeps its hour while it stays on the dial; new ones take the freed hours in order', () => {
    const first = assignSlotHours(['dyn:a', 'dyn:b', 'dyn:c']);
    expect([...first]).toEqual([['dyn:a', 1], ['dyn:b', 5], ['dyn:c', 9]]);
    const next = assignSlotHours(['dyn:b', 'dyn:c', 'dyn:d'], first);
    expect([...next].sort()).toEqual([['dyn:b', 5], ['dyn:c', 9], ['dyn:d', 1]]);
  });
  test('events a fixed place covers never take a dynamic hour', () => {
    const s = state([timed("Leo's Soccer", 1, 2), timed("Maya's Piano Lesson", 2, 3), timed('Choir', 3, 4), timed('Chess club', 4, 5), timed('Origami', 5, 6)]);
    expect(s.dial.filter((place) => place.kind === 'dynamic').map((place) => [place.hour, place.label])).toEqual([[1, 'Piano'], [5, 'Choir'], [9, 'Chess club']]);
  });
});

describe('where everyone is', () => {
  test('inside an event: the people its title names go there; the work calendar is its person’s', () => {
    const s = state([
      timed("Maya's Piano Lesson", -0.5, 0.5),
      timed('Architecture Review', -1, 1, { feed: 'work', id: 'work:1' }),
    ]);
    expect(where(s, 'maya')).toMatchObject({ label: 'Piano', hour: 1 });
    expect(where(s, 'alex')).toMatchObject({ key: 'work', hour: 4 });
    expect(where(s, 'sam')).toMatchObject({ key: 'home', hour: 12, why: null });
  });
  test('an event that names nobody is the whole family’s', () => {
    const s = state([timed('Visit Grandma', -1, 2)]);
    expect(s.people.every((person) => person.key === 'family')).toBe(true);
  });
  test('an all-day event moves people only when it fits a fixed place', () => {
    expect(state([allDay("Maya's Birthday", '2026-12-09', '2026-12-10')]).people.every((p) => p.key === 'home')).toBe(true);
    expect(where(state([allDay("Sam's trip to Berlin", '2026-12-08', '2026-12-11')]), 'sam').key).toBe('away');
  });
  test('a timed event beats an all-day one', () => {
    const s = state([allDay("Sam's trip", '2026-12-08', '2026-12-11'), timed("Sam's dentist", -0.5, 0.5)]);
    expect(where(s, 'sam').key).toBe('doctors');
  });
  test('just before or just after an event elsewhere is Commute; long before is Home', () => {
    expect(where(state([timed("Leo's Soccer", 0.25, 1.25)]), 'leo').key).toBe('commute');
    expect(where(state([timed("Leo's Soccer", -1.2, -0.1)]), 'leo').key).toBe('commute');
    expect(where(state([timed("Leo's Soccer", 2, 3)]), 'leo').key).toBe('home');
    expect(where(state([timed("Leo's Pancakes", 0.25, 1, { location: 'The Burrow Kitchen' })]), 'leo').key).toBe('home');
  });
  test('the dial keeps a dynamic place on its hour across reads', () => {
    const events = [timed("Maya's Piano", -0.5, 0.5), timed('Choir', 1, 2), timed('Chess', 3, 4), timed('Origami', 5, 6)];
    const first = state(events);
    const later = watchState({ events, people: PEOPLE, now: NOW + H, today: '2026-12-09', previousSlots: first.slots });
    expect(later.dial.find((place) => place.label === 'Choir')!.hour).toBe(5);
    expect(later.dial.find((place) => place.label === 'Origami')!.hour).toBe(1);
  });
});

describe('the artwork', () => {
  test('people at one place fan out and take different hand lengths', () => {
    const hands = placeHands([
      { personId: 'a', key: 'home', label: 'Home', hour: 12, why: null },
      { personId: 'b', key: 'work', label: 'Work', hour: 4, why: null },
      { personId: 'c', key: 'home', label: 'Home', hour: 12, why: null },
    ]);
    expect(hands.map((hand) => hand.personId)).toEqual(['a', 'b', 'c']);
    expect(hands[0]).toMatchObject({ size: 'large', angle: -3.5 });
    expect(hands[1]).toMatchObject({ size: 'large', angle: 120 });
    expect(hands[2]).toMatchObject({ size: 'medium', angle: 3.5 });
  });
  test('the time hands read the house zone', () => {
    const angles = clockAngles(new Date('2026-12-09T14:30:15Z'), 'Europe/Berlin');
    expect(angles.hour).toBe(105); // 15:30 in Berlin: half past three
    expect(angles.minute).toBeCloseTo(30.25 * 6, 5);
    expect(angles.second).toBe(90);
  });
  test('names in the lower half run the other way round, so they are never upside down', () => {
    expect(labelArc(12).flipped).toBe(false);
    expect(labelArc(3).flipped).toBe(false);
    expect(labelArc(6).flipped).toBe(true);
    expect(labelArc(8).flipped).toBe(true);
    expect(labelArc(9).flipped).toBe(false);
  });
});
