import { MIN, instantOf, wallOf } from './schedule.js';

const DAY = 86400000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * When the events of an iCalendar text (RFC 5545) keep somebody busy, as [start, end] instants
 * that touch `from`..`to`. This is how Apple calendars and subscribed calendars are read.
 *
 * It never guesses: a text it cannot read in full throws, so the caller closes availability
 * instead of offering a time that is taken. An event is free only when it says so: cancelled,
 * marked free, or declined by `account`.
 *
 * Inside this module a "wall" is a local clock reading held as if it were UTC, which keeps
 * recurrence arithmetic free of time zones until an occurrence is turned into an instant.
 *
 * @param options.zone the owner's time zone, for all-day events and times without a zone.
 * @param options.account the owner's address in this calendar, to recognise what they declined.
 */
export function busyTimes(text, from, to, { zone, account = '' }) {
  const calendars = parse(text).filter((c) => c.name === 'VCALENDAR');
  if (!calendars.length) throw Error('Incomplete calendar text');
  return calendars.flatMap((calendar) => {
    const zones = new Zones(calendar, zone);
    const events = calendar.parts.filter((c) => c.name === 'VEVENT').map((c) => event(c, zones));
    // A changed occurrence is its own VEVENT. It replaces the one its series would have made.
    const replaced = new Map();
    for (const e of events)
      if (e.replaces != null) {
        if (!replaced.has(e.uid)) replaced.set(e.uid, new Set());
        replaced.get(e.uid).add(e.replaces);
      }
    return events
      .filter((e) => !isFree(e.source, account))
      .flatMap((e) => spans(e, from, to, e.replaces == null ? replaced.get(e.uid) : undefined));
  });
}

/** Splits the text into nested components, each with its properties. Refuses a cut-off text. */
function parse(text) {
  const root = { name: '', props: [], parts: [] },
    stack = [root];
  for (const line of text
    .replace(/^\uFEFF/, '')
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/)) {
    if (!line.trim()) continue;
    const prop = property(line);
    if (prop.name === 'BEGIN') {
      const part = { name: prop.value.trim().toUpperCase(), props: [], parts: [] };
      stack.at(-1).parts.push(part);
      stack.push(part);
    } else if (prop.name === 'END') {
      if (stack.length < 2 || stack.pop().name !== prop.value.trim().toUpperCase())
        throw Error('Incomplete calendar text');
    } else stack.at(-1).props.push(prop);
  }
  if (stack.length !== 1) throw Error('Incomplete calendar text');
  return root.parts;
}
function property(line) {
  const colon = /^(?:[^":]|"[^"]*")*:/.exec(line)?.[0].length;
  if (!colon) return { name: '', params: {}, value: '' };
  const [name, ...params] = line.slice(0, colon - 1).match(/(?:[^";]|"[^"]*")+/g) ?? [''];
  return {
    name: name.toUpperCase(),
    params: Object.fromEntries(
      params.map((p) => {
        const [key, value = ''] = p.split(/=(.*)/s);
        return [key.toUpperCase(), value.replaceAll('"', '')];
      }),
    ),
    value: line.slice(colon),
  };
}
const find = (component, name) => component.props.find((p) => p.name === name);
const valueOf = (component, name) => find(component, name)?.value.trim().toUpperCase();

function isFree(component, account) {
  if (valueOf(component, 'STATUS') === 'CANCELLED') return true;
  if (valueOf(component, 'TRANSP') === 'TRANSPARENT') return true;
  if (valueOf(component, 'X-MICROSOFT-CDO-BUSYSTATUS') === 'FREE') return true;
  const self = 'mailto:' + account.toLowerCase();
  return (
    !!account &&
    component.props.some(
      (p) =>
        p.name === 'ATTENDEE' &&
        p.params.PARTSTAT?.toUpperCase() === 'DECLINED' &&
        (p.value.trim().toLowerCase() === self ||
          p.params.EMAIL?.toLowerCase() === account.toLowerCase()),
    )
  );
}

/** Reads DATE or DATE-TIME text as a wall time. */
function wallTime(text) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(text.trim());
  if (!m) throw Error('Invalid provider time');
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return { wall, isDate: m[4] === undefined, isUtc: !!m[7] };
}
function durationOf(text) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!m) throw Error('Invalid provider time');
  const [weeks, days, hours, minutes, seconds] = m.slice(2).map((n) => Number(n ?? 0));
  // Days are calendar days, so they move the wall clock; hours are exact time.
  return {
    days: weeks * 7 + days,
    exact: (hours * 60 + minutes) * MIN + seconds * 1000,
    negative: m[1] === '-',
  };
}

const UTC = { instant: (wall) => wall, wall: (instant) => instant };
const named = (name) => ({
  instant: (wall) => instantOf(wall, name),
  wall: (instant) => wallOf(instant, name),
});

/** The time zones a calendar text names: by their IANA name, or by the rules it carries. */
class Zones {
  constructor(calendar, ownerZone) {
    this.calendar = calendar;
    this.local = named(ownerZone);
    this.known = new Map();
  }
  get(id) {
    if (!id) return this.local;
    if (!this.known.has(id)) this.known.set(id, this.read(id));
    return this.known.get(id);
  }
  read(id) {
    // Some programs put a path before the name, as in /example.org/20260101/Europe/Madrid.
    const parts = id.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const name = parts.slice(i).join('/');
      // Only Area/City names: an abbreviation such as EST can mean something else in the text.
      if (!name.includes('/') && name !== 'UTC') break;
      try {
        new Intl.DateTimeFormat('en', { timeZone: name });
        return named(name);
      } catch {}
    }
    const rules = this.calendar.parts.find(
      (c) => c.name === 'VTIMEZONE' && find(c, 'TZID')?.value.trim() === id,
    );
    if (!rules?.parts.length) throw Error('Unknown calendar time zone');
    return zoneOfRules(rules);
  }
}
function offsetOf(component, name) {
  const m = /^([+-])(\d\d)(\d\d)(\d\d)?$/.exec(valueOf(component, name) ?? '');
  if (!m) throw Error('Unknown calendar time zone');
  return (m[1] === '-' ? -1 : 1) * ((+m[2] * 60 + +m[3]) * MIN + +(m[4] ?? 0) * 1000);
}
/** A zone from its VTIMEZONE: each part says when an offset starts, usually once a year. */
function zoneOfRules(component) {
  const parts = component.parts.map((part) => {
    const start = wallTime(find(part, 'DTSTART')?.value ?? '').wall;
    return {
      start,
      before: offsetOf(part, 'TZOFFSETFROM'),
      offset: offsetOf(part, 'TZOFFSETTO'),
      rule: ruleOf(part, UTC),
      dates: part.props
        .filter((p) => p.name === 'RDATE')
        .flatMap((p) => p.value.split(',').map((v) => wallTime(v).wall)),
    };
  });
  const years = new Map();
  // The changes near a wall time, as wall times on the clock before each change.
  const changes = (wall) => {
    const year = new Date(wall).getUTCFullYear();
    if (!years.has(year)) {
      const last = Date.UTC(year + 1, 0, 3);
      years.set(
        year,
        parts
          .flatMap((p) => {
            const at = [p.start, ...p.dates].filter((w) => w <= last);
            if (p.rule) at.push(...occurrences(p.rule, p.start, last - 800 * DAY, last));
            return at.map((w) => ({ at: w, before: p.before, offset: p.offset }));
          })
          .sort((a, b) => a.at - b.at),
      );
    }
    return years.get(year);
  };
  const first = parts.reduce((a, b) => (b.start < a.start ? b : a));
  return {
    instant(wall) {
      const last = changes(wall).findLast((c) => c.at <= wall);
      return wall - (last ? last.offset : first.before);
    },
    wall(instant) {
      const last = changes(instant).findLast((c) => c.at - c.before <= instant);
      return instant + (last ? last.offset : first.before);
    },
  };
}

function event(source, zones) {
  const starts = find(source, 'DTSTART');
  if (!starts) throw Error('Incomplete calendar time');
  const read = (prop, text = prop.value) => {
    const time = wallTime(text);
    return {
      ...time,
      zone: time.isUtc ? UTC : time.isDate ? zones.local : zones.get(prop.params.TZID),
    };
  };
  const instant = (t) => t.zone.instant(t.wall);
  const start = read(starts),
    ends = find(source, 'DTEND'),
    lasts = find(source, 'DURATION');
  // How far the end is from the start: whole days on the wall clock, then exact time.
  let days = 0,
    exact = 0;
  if (ends) {
    const end = read(ends);
    if (start.isDate) days = Math.round((end.wall - start.wall) / DAY);
    else exact = instant(end) - instant(start);
  } else if (lasts) {
    const d = durationOf(lasts.value.trim().toUpperCase());
    if (!d.negative) ({ days, exact } = d);
  } else if (start.isDate) days = 1;
  const list = (name) =>
    source.props
      .filter((p) => p.name === name)
      .flatMap((p) =>
        p.value.split(',').map((text) => {
          // An RDATE may be a period. Its own length is rare and only its start is given here.
          if (text.includes('/')) throw Error('Unsupported calendar rule');
          return read(p, text);
        }),
      );
  const replaces = find(source, 'RECURRENCE-ID');
  if (replaces?.params.RANGE) throw Error('Unsupported calendar rule');
  return {
    source,
    uid: find(source, 'UID')?.value ?? '',
    start,
    days,
    exact,
    rule: replaces ? null : ruleOf(source, start.zone, start.isDate),
    extra: replaces ? [] : list('RDATE'),
    except: list('EXDATE'),
    replaces: replaces ? instant(read(replaces)) : null,
  };
}

/** The event's busy spans that touch from..to, one per occurrence. */
function spans(e, from, to, replaced) {
  if (e.days <= 0 && e.exact <= 0) return [];
  const { zone } = e.start;
  // No zone is more than a day from UTC, so this margin keeps every candidate.
  const first = from - e.days * DAY - e.exact - 2 * DAY,
    last = to + 2 * DAY;
  const walls = new Set([e.start.wall]);
  if (e.rule) for (const w of occurrences(e.rule, e.start.wall, first, last)) walls.add(w);
  const starts = [...walls]
    .filter((w) => w >= first && w <= last)
    .map((wall) => ({ wall, zone }))
    .concat(e.extra.filter((t) => t.wall >= first && t.wall <= last));
  const exceptDays = new Set(e.except.filter((t) => t.isDate).map((t) => t.wall));
  const exceptTimes = new Set(e.except.filter((t) => !t.isDate).map((t) => t.zone.instant(t.wall)));
  const result = [];
  for (const { wall, zone: own } of starts) {
    const start = own.instant(wall);
    if (exceptDays.has(wall - (((wall % DAY) + DAY) % DAY)) || exceptTimes.has(start)) continue;
    if (replaced?.has(start)) continue;
    const end = (e.days ? own.instant(wall + e.days * DAY) : start) + e.exact;
    if (start < to && end > from) result.push([start, end]);
  }
  return result;
}

const RULE_PARTS = new Set(
  'FREQ INTERVAL COUNT UNTIL BYDAY BYMONTHDAY BYMONTH BYSETPOS WKST'.split(' '),
);
function ruleOf(component, zone, isDate = false) {
  const rules = component.props.filter((p) => p.name === 'RRULE');
  if (!rules.length) return null;
  if (rules.length > 1 || component.props.some((p) => p.name === 'EXRULE'))
    throw Error('Unsupported calendar rule');
  const parts = Object.fromEntries(
    rules[0].value
      .trim()
      .toUpperCase()
      .split(';')
      .filter(Boolean)
      .map((p) => p.split('=')),
  );
  const numbers = (name, min, max) => {
    if (parts[name] === undefined) return null;
    const list = parts[name].split(',').map(Number);
    if (!list.every((n) => Number.isInteger(n) && n && n >= min && n <= max))
      throw Error('Unsupported calendar rule');
    return list;
  };
  if (
    !['YEARLY', 'MONTHLY', 'WEEKLY', 'DAILY'].includes(parts.FREQ) ||
    // A part this reader does not know could add or move occurrences.
    !Object.keys(parts).every((k) => RULE_PARTS.has(k) || k.startsWith('X-'))
  )
    throw Error('Unsupported calendar rule');
  let until = Infinity;
  if (parts.UNTIL) {
    const t = wallTime(parts.UNTIL);
    until = t.isDate ? t.wall + DAY - 1 : t.isUtc && !isDate ? zone.wall(t.wall) : t.wall;
  }
  const weekStart = WEEKDAYS.indexOf(parts.WKST ?? 'MO');
  if (weekStart < 0) throw Error('Unsupported calendar rule');
  return {
    freq: parts.FREQ,
    interval: numbers('INTERVAL', 1, 10000)?.[0] ?? 1,
    count: numbers('COUNT', 1, 1e6)?.[0] ?? Infinity,
    until,
    weekStart,
    months: numbers('BYMONTH', 1, 12),
    monthDays: numbers('BYMONTHDAY', -31, 31),
    positions: numbers('BYSETPOS', -366, 366),
    weekdays:
      parts.BYDAY?.split(',').map((text) => {
        const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(text);
        if (!m) throw Error('Unsupported calendar rule');
        return { nth: Number(m[1] ?? 0), day: WEEKDAYS.indexOf(m[2]) };
      }) ?? null,
  };
}

const weekday = (day) => new Date(day).getUTCDay();
const daysBetween = (first, end) =>
  Array.from({ length: Math.round((end - first) / DAY) }, (_, i) => first + i * DAY);
/** Whether a day is one of the rule's weekdays, counting "second Tuesday" within first..end. */
function onWeekday(rule, day, first, end) {
  return rule.weekdays.some(({ nth, day: wanted }) => {
    if (weekday(day) !== wanted) return false;
    if (!nth) return true;
    return nth > 0
      ? Math.floor((day - first) / (7 * DAY)) + 1 === nth
      : Math.floor((end - DAY - day) / (7 * DAY)) + 1 === -nth;
  });
}
function onMonthDay(rule, day) {
  const d = new Date(day),
    length = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return rule.monthDays.some((n) => (n > 0 ? n : length + 1 + n) === d.getUTCDate());
}

/** The wall times a rule makes between `first` and `last`, in order. `start` is always the first. */
function* occurrences(rule, start, first, last) {
  const time = ((start % DAY) + DAY) % DAY,
    day = start - time,
    d = new Date(day),
    year = d.getUTCFullYear(),
    month = d.getUTCMonth();
  // The nth period of the rule, as its first day and the day after its last.
  const period = {
    DAILY: (n) => [day + n * DAY, day + (n + 1) * DAY],
    WEEKLY: (n) => {
      const monday = day - ((weekday(day) - rule.weekStart + 7) % 7) * DAY + n * 7 * DAY;
      return [monday, monday + 7 * DAY];
    },
    MONTHLY: (n) => [Date.UTC(year, month + n, 1), Date.UTC(year, month + n + 1, 1)],
    YEARLY: (n) => [Date.UTC(year + n, 0, 1), Date.UTC(year + n + 1, 0, 1)],
  }[rule.freq];
  const inMonth = (x) => !rule.months || rule.months.includes(new Date(x).getUTCMonth() + 1);
  const matches = {
    DAILY: (x) =>
      (!rule.monthDays || onMonthDay(rule, x)) &&
      (!rule.weekdays || rule.weekdays.some((w) => w.day === weekday(x))),
    WEEKLY: (x) =>
      rule.weekdays ? rule.weekdays.some((w) => w.day === weekday(x)) : weekday(x) === weekday(day),
    MONTHLY: (x, a, b) =>
      rule.monthDays || rule.weekdays
        ? (!rule.monthDays || onMonthDay(rule, x)) && (!rule.weekdays || onWeekday(rule, x, a, b))
        : new Date(x).getUTCDate() === d.getUTCDate(),
    YEARLY: (x, a, b) => {
      const m = new Date(x);
      if (!rule.monthDays && !rule.weekdays)
        return m.getUTCDate() === d.getUTCDate() && (!!rule.months || m.getUTCMonth() === month);
      if (rule.monthDays && !onMonthDay(rule, x)) return false;
      if (!rule.weekdays) return true;
      // With BYMONTH, "first Sunday" counts within the month, otherwise within the year.
      return rule.months
        ? onWeekday(
            rule,
            x,
            Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), 1),
            Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1),
          )
        : onWeekday(rule, x, a, b);
    },
  }[rule.freq];
  let made = 1;
  if (start >= first && start <= last) yield start;
  // Only a counted rule has to be walked from its beginning.
  const longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[rule.freq] * DAY;
  let n = 0;
  if (rule.count === Infinity)
    n = Math.max(0, Math.floor((first - day) / longest / rule.interval) - 1) * rule.interval;
  for (; made < rule.count; n += rule.interval) {
    const [a, b] = period(n);
    if (a > last || a > rule.until) return;
    let days = daysBetween(a, b).filter((x) => inMonth(x) && matches(x, a, b));
    if (rule.positions)
      days = days.filter(
        (_, i) => rule.positions.includes(i + 1) || rule.positions.includes(i - days.length),
      );
    for (const x of days) {
      const wall = x + time;
      if (wall <= start) continue;
      if (wall > last || wall > rule.until || made >= rule.count) return;
      made++;
      if (wall >= first) yield wall;
    }
  }
}
