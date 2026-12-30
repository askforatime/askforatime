export const MIN = 60000;
export const DAY = 86400000;
const formats = new Map();
function breakdown(stamp, zone) {
  if (!formats.has(zone))
    formats.set(
      zone,
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    );
  const v = Object.fromEntries(
    formats
      .get(zone)
      .formatToParts(stamp)
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute);
}
export function dayKey(stamp, zone) {
  return Math.floor(breakdown(stamp, zone) / DAY);
}
function instant(wall, zone, shiftAcrossGap = false) {
  let v = wall,
    afterGap = NaN;
  for (let i = 0; i < 4; i++) {
    const observed = breakdown(v, zone),
      difference = wall - observed;
    if (observed > wall && (!Number.isFinite(afterGap) || v < afterGap)) afterGap = v;
    if (!difference) return v;
    v += difference;
  }
  // A window boundary inside the missing hour is skipped. A rolling horizon moves
  // forward by the gap so the other weeks remain bookable.
  return shiftAcrossGap ? afterGap : NaN;
}
/** The clock reading in `zone` at an instant, held as if it were UTC, to the second. */
export function wallOf(stamp, zone) {
  const seconds = ((stamp % MIN) + MIN) % MIN;
  return breakdown(stamp - seconds, zone) + seconds;
}
/** The instant a clock in `zone` shows `wall`. One the clock skips moves forward by the gap. */
export function instantOf(wall, zone) {
  const seconds = ((wall % MIN) + MIN) % MIN;
  return instant(wall - seconds, zone, true) + seconds;
}
function minutes(text) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)) throw Error('Invalid weekly hours');
  return Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
}
/** An event type's length. A legacy policy is keyed by its length and does not repeat it. */
export function minutesOf(policy, key) {
  const n = policy.minutes ?? Number(key);
  return Number.isSafeInteger(n) ? n : NaN;
}
export function policyFor(all, length) {
  const p = all[length];
  if (!p || !p.owner_zone || !p.weekly_hours || !(minutesOf(p, length) > 0))
    throw Error('Missing scheduling policy');
  for (const name of [
    'horizon_days',
    'step_minutes',
    'buffer_before_minutes',
    'buffer_after_minutes',
    'notice_minutes',
  ]) {
    if (!Number.isSafeInteger(p[name]) || p[name] < 0) throw Error('Invalid scheduling policy');
  }
  if (
    !p.horizon_days ||
    !p.step_minutes ||
    (p.reminder_minutes != null &&
      (!Number.isSafeInteger(p.reminder_minutes) || p.reminder_minutes < 1)) ||
    (p.daily_limit != null && (!Number.isSafeInteger(p.daily_limit) || p.daily_limit < 1))
  )
    throw Error('Invalid scheduling window');
  return p;
}
export function grid(all, key, now, fromDay, days = 7) {
  const p = policyFor(all, key),
    length = minutesOf(p, key),
    today = dayKey(now, p.owner_zone);
  const first = Math.max(today, fromDay ?? today),
    last = Math.min(first + days, today + p.horizon_days + 1);
  const horizon = instant(breakdown(now, p.owner_zone) + p.horizon_days * DAY, p.owner_zone, true);
  const result = new Set();
  for (let day = first; day < last; day++) {
    const wall = day * DAY,
      key = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(wall).getUTCDay()];
    for (const [open, close] of p.weekly_hours[key] ?? []) {
      const left = instant(wall + minutes(open) * MIN, p.owner_zone),
        right = instant(wall + minutes(close) * MIN, p.owner_zone);
      for (
        let t = left;
        t + (length + p.buffer_after_minutes) * MIN <= right;
        t += p.step_minutes * MIN
      ) {
        if (
          t - p.buffer_before_minutes * MIN >= left &&
          t >= now + p.notice_minutes * MIN &&
          t + length * MIN <= horizon
        )
          result.add(t);
      }
    }
  }
  return [...result].sort((a, b) => a - b);
}
export function interval(p, start, length) {
  return [start - p.buffer_before_minutes * MIN, start + (length + p.buffer_after_minutes) * MIN];
}
export function overlaps(a, b) {
  return a[0] < b[1] && a[1] > b[0];
}
