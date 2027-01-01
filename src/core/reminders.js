import { MIN } from './schedule.js';

/**
 * When to remind a guest of a meeting booked or moved now, or null for no reminder. The mail that
 * says it's booked goes out now too, so a reminder comes at least an hour after it: at short
 * notice, an hour before the meeting instead of `advance` minutes, or not at all.
 */
export function reminderDue(start, advance, now) {
  if (!(advance > 0)) return null;
  const due = [advance, Math.min(advance, 60)].map((minutes) => start - minutes * MIN);
  return due.find((time) => time >= now + 60 * MIN) ?? null;
}
