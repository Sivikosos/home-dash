/**
 * THE WATCH — the Weasley-style "where is everyone" clock (see AGENTS.md § 7).
 *
 *   places.ts       the dial: nine fixed places, three dynamic hours, keyword rules, timings
 *   classify.ts     one event → a fixed place, a dynamic label, or nowhere
 *   slots.ts        which three dynamic places get the spare hours, and keeping them put
 *   whereabouts.ts  everyone's place right now (`watchState`)
 *   geometry.ts     the artwork's measurements, hand fan-out, clock angles, label arcs
 *   Watch.tsx       the component the idle front page draws
 *
 * Server side, the calendar's wall panel carries the upcoming events as
 * `blocks.calendar.watch` (server/modules/calendar/watch.ts).
 */
export { Watch, type WatchProps } from './Watch.tsx';
export { watchState, type DialPlace, type WatchState, type Whereabout } from './whereabouts.ts';
export { classifyEvent, dynamicLabel, type WatchEvent } from './classify.ts';
export { assignSlotHours, pickDynamicPlaces } from './slots.ts';
export { DYNAMIC_HOURS, FIXED_PLACES, LOOKAHEAD_DAYS } from './places.ts';
