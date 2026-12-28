import test from 'node:test';
import assert from 'node:assert/strict';
import { busyTimes } from '../src/core/icalendar.js';

const zone = 'America/Chicago';
const at = (text) => Date.parse(text);
const from = at('2027-01-04T00:00:00Z'),
  to = at('2027-01-11T00:00:00Z');
const calendar = (...lines) => ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'].join('\r\n');
const event = (...lines) => ['BEGIN:VEVENT', 'UID:one', ...lines, 'END:VEVENT'].join('\r\n');
const read = (text, options = {}) =>
  busyTimes(text, options.from ?? from, options.to ?? to, { zone, ...options })
    .sort((a, b) => a[0] - b[0])
    .map((span) => span.map((t) => new Date(t).toISOString().slice(0, 16)));

test('a time counts in UTC, in a named zone, or in the owner’s zone when it names none', () => {
  const text = calendar(
    event('DTSTART:20270104T150000Z', 'DTEND:20270104T160000Z'),
    event('DTSTART;TZID=Europe/Madrid:20270105T150000', 'DURATION:PT45M'),
    event('DTSTART;TZID="/example.org/2026/Europe/Madrid":20270106T150000', 'DURATION:PT45M'),
    event('DTSTART:20270107T090000', 'DTEND:20270107T100000'),
  );
  assert.deepEqual(read(text), [
    ['2027-01-04T15:00', '2027-01-04T16:00'],
    ['2027-01-05T14:00', '2027-01-05T14:45'],
    ['2027-01-06T14:00', '2027-01-06T14:45'],
    ['2027-01-07T15:00', '2027-01-07T16:00'],
  ]);
});

test('an all-day event fills the owner’s day, and an event outside the range is left out', () => {
  const text = calendar(
    event('DTSTART;VALUE=DATE:20270106'),
    event('DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270110'),
    event('DTSTART;VALUE=DATE:20270301'),
  );
  assert.deepEqual(read(text), [
    ['2027-01-06T06:00', '2027-01-07T06:00'],
    ['2027-01-08T06:00', '2027-01-10T06:00'],
  ]);
});

test('an event is free only when it is cancelled, marked free or declined by the owner', () => {
  const time = ['DTSTART:20270104T150000Z', 'DTEND:20270104T160000Z'];
  const who = (state, address) => 'ATTENDEE;PARTSTAT=' + state + ':mailto:' + address;
  const busy = (...lines) =>
    read(calendar(event(...time, ...lines)), { account: 'Sam@example.test' }).length;
  assert.equal(busy('STATUS:CANCELLED'), 0);
  assert.equal(busy('TRANSP:TRANSPARENT'), 0);
  assert.equal(busy('X-MICROSOFT-CDO-BUSYSTATUS:FREE'), 0);
  assert.equal(busy(who('DECLINED', 'sam@example.test')), 0);
  assert.equal(busy(who('DECLINED', 'guest@example.test')), 1);
  assert.equal(busy(who('TENTATIVE', 'sam@example.test')), 1);
  assert.equal(busy('STATUS:TENTATIVE'), 1);
});

test('a weekly meeting keeps its local hour when the clocks change', () => {
  const text = calendar(
    event(
      'DTSTART;TZID=America/New_York:20260105T090000',
      'DTEND;TZID=America/New_York:20260105T100000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO',
    ),
  );
  assert.deepEqual(read(text, { from: at('2027-03-08T00:00Z'), to: at('2027-03-16T00:00Z') }), [
    ['2027-03-08T14:00', '2027-03-08T15:00'],
    ['2027-03-15T13:00', '2027-03-15T14:00'],
  ]);
});

test('a skipped occurrence frees its time and a moved one is busy at its new time only', () => {
  const text = calendar(
    event(
      'DTSTART;TZID=America/Chicago:20270104T090000',
      'DURATION:PT1H',
      'RRULE:FREQ=DAILY;COUNT=4',
      'EXDATE;TZID=America/Chicago:20270105T090000',
    ),
    event(
      'RECURRENCE-ID;TZID=America/Chicago:20270106T090000',
      'DTSTART;TZID=America/Chicago:20270108T130000',
      'DURATION:PT1H',
    ),
    event('RECURRENCE-ID:20270107T150000Z', 'DTSTART:20270107T150000Z', 'STATUS:CANCELLED'),
  );
  assert.deepEqual(read(text), [
    ['2027-01-04T15:00', '2027-01-04T16:00'],
    ['2027-01-08T19:00', '2027-01-08T20:00'],
  ]);
});

test('a rule ends where it says, and an unusual one is still followed', () => {
  const starts = (start, rule, a, b) =>
    read(calendar(event('DTSTART:' + start, 'DURATION:PT1H', 'RRULE:' + rule)), {
      from: at(a),
      to: at(b),
    }).map(([s]) => s.slice(0, 10));
  assert.deepEqual(
    starts('20270104T150000', 'FREQ=DAILY;UNTIL=20270106T210000Z', '2027-01-01', '2027-02-01'),
    ['2027-01-04', '2027-01-05', '2027-01-06'],
  );
  assert.deepEqual(
    starts('20260113T150000Z', 'FREQ=MONTHLY;BYDAY=2TU', '2027-01-01', '2027-03-31'),
    ['2027-01-12', '2027-02-09', '2027-03-09'],
  );
  assert.deepEqual(
    starts(
      '20260130T150000Z',
      'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
      '2027-01-01',
      '2027-02-28',
    ),
    ['2027-01-29', '2027-02-26'],
  );
  assert.deepEqual(starts('20240229T150000Z', 'FREQ=YEARLY', '2027-01-01', '2028-12-31'), [
    '2028-02-29',
  ]);
});

test('a zone the text defines itself is used when its name is not a known one', () => {
  const zoneText = [
    'BEGIN:VTIMEZONE',
    'TZID:Eastern Standard Time',
    'BEGIN:STANDARD',
    'DTSTART:16010101T020000',
    'TZOFFSETFROM:-0400',
    'TZOFFSETTO:-0500',
    'RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'DTSTART:16010101T020000',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0400',
    'RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
  ];
  const text = calendar(
    ...zoneText,
    event(
      'DTSTART;TZID=Eastern Standard Time:20270104T090000',
      'DTEND;TZID=Eastern Standard Time:20270104T100000',
      'RRULE:FREQ=WEEKLY',
    ),
  );
  assert.deepEqual(read(text), [['2027-01-04T14:00', '2027-01-04T15:00']]);
  assert.deepEqual(read(text, { from: at('2027-07-05'), to: at('2027-07-06') }), [
    ['2027-07-05T13:00', '2027-07-05T14:00'],
  ]);
});

test('a text that cannot be read in full is refused, never read as free', () => {
  const time = ['DTSTART:20270104T150000Z', 'DURATION:PT1H'];
  for (const text of [
    '',
    '<html>Sign in</html>',
    calendar(event(...time)).replace('END:VCALENDAR', ''),
    calendar(event('SUMMARY:No time')),
    calendar(event('DTSTART:soon')),
    calendar(event('DTSTART;TZID=Nowhere:20270104T150000', 'DURATION:PT1H')),
    calendar(event(...time, 'RRULE:FREQ=HOURLY')),
    calendar(event(...time, 'RRULE:FREQ=YEARLY;BYWEEKNO=20')),
  ])
    assert.throws(() => read(text), Error, text);
});
