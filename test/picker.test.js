import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, dayKey } from '../src/core/schedule.js';
import { dayRange, stripDays, zoneName } from '../src/surfaces/picker.js';
import { fixture, guest, monday, origin, policy } from './support.js';

const DAY = 1440 * MIN;
/** The calendar taken from `from` to `to`, in days after the fixture's Monday began in Chicago. */
const taken = (f, from, to) => {
  const midnight = Date.parse('2026-12-14T06:00:00Z');
  f.app.engine.provider.busy = async () => [[midnight + from * DAY, midnight + to * DAY]];
};

test('the picker shows a week of days, with the first open one picked and full ones closed', async () => {
  const f = fixture();
  taken(f, 0, 1);
  const { data } = await f.call('/30min');
  assert.equal((data.match(/name="day"/g) ?? []).length, 7);
  assert.match(data, /Dec 14 – 20/);
  assert.match(data, /aria-label="Monday, December 14, no open times" disabled/);
  assert.match(data, /aria-label="Tuesday, December 15, 14 times" checked/);
  assert.match(data, /<legend>Tuesday, December 15<\/legend>/);
  assert.match(data, /Morning.*Afternoon/s);
});

test('no time is picked for the guest', async () => {
  const { data } = await fixture().call('/30min');
  assert.doesNotMatch(data, /name="start"[^>]* checked/);
});

test('a guest who asks for no week starts at the first one with open times', async () => {
  const f = fixture();
  taken(f, 0, 7);
  assert.match((await f.call('/30min')).data, /Dec 21 – 27/);
  const asked = (await f.call('/30min?week=0')).data;
  assert.match(asked, /booked up this week/);
  assert.match(asked, /href="\/30min\?week=1[^"]*">Look at the next week/);
});

test('an assistant that asks for no week gets the same one, with its dates', async () => {
  const f = fixture();
  taken(f, 0, 7);
  const list = async (input) =>
    (await f.api('availability.list', { event_type: '30min', ...input })).data;
  const first = await list();
  assert.deepEqual([first.week, first.from, first.to], [1, '2026-12-21', '2026-12-27']);
  assert.ok(first.slots.length > 0);
  // A week that was asked for is answered as asked, even when it is empty.
  const asked = await list({ week: 0 });
  assert.deepEqual([asked.week, asked.from, asked.to], [0, '2026-12-14', '2026-12-20']);
  assert.equal(asked.slots.length, 0);
});

test('lists asked for together share one read of the calendars, but a booking reads for itself', async () => {
  const f = fixture();
  taken(f, 0, 7);
  const { engine } = f.app,
    { provider } = engine,
    { busy } = provider,
    { busyForList } = engine;
  // The calendars answer once all four lists have asked, however slowly those arrive.
  let reads = 0,
    asked = 0,
    answer;
  const allAsked = new Promise((done) => (answer = done));
  engine.busyForList = (...range) => {
    const shared = busyForList.apply(engine, range);
    if (++asked === 4) answer();
    return shared;
  };
  provider.busy = async (...range) => {
    reads++;
    await allAsked;
    return busy(...range);
  };
  const list = (input) => f.api('availability.list', { event_type: '30min', ...input });
  const together = await Promise.all([list(), list(), list(), list({ week: 1 })]);
  assert.deepEqual(
    together.map(({ data }) => data.week),
    [1, 1, 1, 1],
  );
  assert.equal(reads, 1);
  const [{ data }] = await Promise.all([
    list(),
    engine.clear({ event_type: '30min', minutes: 30 }, Date.parse('2026-12-21T16:00:00Z')),
  ]);
  assert.ok(data.slots.length > 0);
  assert.equal(reads, 3);
});

test('an invite lists its times without naming a week', async () => {
  const f = fixture();
  const made = await f.api(
    'invites.create',
    { event_type: '30min', starts: ['2026-12-21T16:00:00Z'] },
    f.ownerHeaders,
  );
  const { data } = await f.api('availability.list', { invite: made.data.invite });
  assert.equal(data.slots.length, 1);
  assert.ok(!('from' in data) && !('to' in data));
});

test('a picker with nothing open anywhere ends without a time to pick', async () => {
  const f = fixture();
  taken(f, 0, 60);
  const page = await f.call('/30min');
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.data, /name="start"/);
});

test('the times fall on the guest’s own days', async () => {
  const { data } = await fixture().call('/30min?zone=Asia/Tokyo');
  assert.match(data, /Japan Standard Time \(Tokyo\)/);
  assert.match(data, /Tuesday, December 15, \d+ times" checked/);
  assert.match(data, /Overnight/);
});

test('an invite shows every day it has, and picks its only time', async () => {
  const f = fixture();
  const page = async (starts) => {
    const made = await f.api('invites.create', { event_type: '30min', starts }, f.ownerHeaders);
    return (await f.call('/i/' + made.data.invite)).data;
  };
  const several = await page(['2026-12-16T18:00:00Z', '2026-12-21T16:00:00Z']);
  assert.doesNotMatch(several, /name="day"/);
  assert.match(several, /Wednesday, December 16<.*Monday, December 21</s);
  assert.doesNotMatch(several, /name="start"[^>]* checked/);
  assert.match(await page(['2026-12-16T18:00:00Z']), /name="start"[^>]* checked/);
});

test('moving a booking says when it is now and asks only for the new time', async () => {
  const f = fixture();
  const { data } = await f.call('/30min');
  const response = await f.form('/30min', {
    action: 'book',
    start: data.match(/name="start" value="(\d+)"/)[1],
    offer: data.match(/name="offer" value="([^"]+)"/)[1],
    email: guest,
  });
  const path = response.headers.get('Location') + '?reschedule=1';
  const moving = (await f.call(path)).data;
  assert.match(moving, /You're booked for/);
  assert.match(moving, /Back to booking/);
  assert.doesNotMatch(moving, /name="email"/);
});

test('the picker script is served from the Worker', async () => {
  const response = await fixture().app.fetch(new Request(origin + '/picker.js'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /javascript/);
});

test('days and zones read the way people say them', () => {
  const from = dayKey(monday, policy.owner_zone);
  assert.equal(dayRange(from, from + 6), 'Dec 14 – 20');
  assert.equal(dayRange(from + 14, from + 20), 'Dec 28 – Jan 3');
  assert.equal(zoneName('America/Chicago'), 'Central Time (Chicago)');
  assert.equal(zoneName('UTC'), 'UTC');
  // Times a day ahead of the owner's week move the strip; both edges in use widen it.
  assert.deepEqual(stripDays(10, [11, 17]), [11, 12, 13, 14, 15, 16, 17]);
  assert.equal(stripDays(10, [10, 17]).length, 8);
  assert.equal(stripDays(10, []).length, 7);
});
