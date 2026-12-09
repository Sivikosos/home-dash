/**
 * THE FAMILY'S WEEK: it starts on Monday.
 *
 * Every calendar surface — the portal's month and week, the wall's month,
 * week and day picker, and the server's month grid and week read — asks this
 * file where a week starts, so they can never disagree. Weekday NAME lists
 * indexed by `Date#getUTCDay()` (0 = Sunday) are lookups, not orderings, and
 * stay as JavaScript numbers them.
 *
 * Day keys are `YYYY-MM-DD`; arithmetic is done at noon UTC so no zone or
 * daylight-saving change can move a day.
 */

/** Column heads in week order, Monday first. */
export const WEEK_DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

const noon = (day: string) => new Date(`${day}T12:00:00.000Z`);

/** A day's place in the week: 0 for Monday through 6 for Sunday. */
export function weekColumn(day: string): number {
  return (noon(day).getUTCDay() + 6) % 7;
}

/** The Monday on or before `day`: where its week starts. */
export function mondayOf(day: string): string {
  const at = noon(day);
  at.setUTCDate(at.getUTCDate() - weekColumn(day));
  return at.toISOString().slice(0, 10);
}
