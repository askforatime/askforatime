import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, guest, origin } from './support.js';
import { MIN } from '../src/core/schedule.js';

const request = (f, extra = {}) =>
  f.api('availability.list', { event_type: '30min' }).then(({ data }) => ({
    event_type: '30min',
    start: data.slots[0].start,
    offer: data.offer,
    guest_email: guest,
    ...extra,
  }));
const managePath = (booking) => new URL(booking.manage_url).pathname;

test('an agent booking is held until the guest confirms from the emailed manage link', async () => {
  const f = fixture();
  const created = await f.api('bookings.create', await request(f, { agent: 'Dana’s assistant' }));
  assert.equal(created.status, 200);
  assert.equal(created.data.status, 'awaiting_confirmation');
  assert.equal(created.data.meeting_url, undefined);
  assert.ok(Date.parse(created.data.confirm_by) > 0);
  assert.equal(f.events.size, 0, 'nothing reaches the calendar before the guest agrees');
  assert.deepEqual(f.sent, [
    { kind: 'confirm', to: guest, url: created.data.manage_url, agent: 'Dana’s assistant' },
  ]);

  const path = managePath(created.data);
  const page = await f.call(path);
  assert.match(page.data, /Confirm this booking/);
  assert.match(page.data, /Dana’s assistant/);
  assert.equal((await f.form(path, { action: 'confirm' })).status, 303);
  assert.equal(f.events.size, 1);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['confirm', 'confirmed'],
  );

  const read = await f.api('bookings.get', { booking: created.data.booking });
  assert.equal(read.data.status, 'confirmed');
  assert.equal(read.data.meeting_url, 'https://meet.google.com/abc-defg-hij');
  assert.equal(f.app.row(created.data.booking.split('.')[0]).channel, 'api');
});

test('the caller that asked for a booking cannot confirm it on any machine surface', async () => {
  const f = fixture();
  const { data } = await f.api('bookings.create', await request(f));
  assert.equal(
    (await f.call('/api/v1/bookings.confirm', { method: 'POST', body: { booking: data.booking } }))
      .status,
    404,
  );
  const mcp = await f.call('/mcp', {
    method: 'POST',
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'bookings_confirm', arguments: { booking: data.booking } },
    },
  });
  assert.equal(mcp.data.result.isError, true);
  const a2a = await f.call('/a2a', {
    method: 'POST',
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'message/send',
      params: {
        message: {
          parts: [
            { kind: 'data', data: { skill: 'bookings.confirm', input: { booking: data.booking } } },
          ],
        },
      },
    },
  });
  assert.equal(a2a.data.result.status.state, 'rejected');
  assert.equal(f.events.size, 0);
});

test('an unconfirmed hold lapses, frees its time and can be declined earlier', async () => {
  const f = fixture();
  const input = await request(f);
  const held = (await f.api('bookings.create', input)).data;
  const taken = (await f.api('availability.list', { event_type: '30min' })).data.slots.map(
    (s) => s.start,
  );
  assert.ok(!taken.includes(input.start), 'a held time is not offered to anyone else');
  f.advance(121 * MIN);
  await f.app.alarm();
  assert.equal((await f.api('bookings.get', { booking: held.booking })).data.status, 'expired');
  assert.equal((await f.form(managePath(held), { action: 'confirm' })).status, 409);
  assert.equal(f.events.size, 0);

  const g = fixture();
  const other = (await g.api('bookings.create', await request(g))).data;
  assert.equal(
    (await g.api('bookings.cancel', { booking: other.booking })).data.status,
    'cancelled',
  );
  assert.equal(g.events.size, 0);
  assert.deepEqual(
    g.sent.map((s) => s.kind),
    ['confirm'],
  );
});

test('holds are capped per guest so an agent cannot fence off the calendar', async () => {
  const f = fixture();
  const list = (await f.api('availability.list', { event_type: '30min' })).data;
  const book = (i) =>
    f.api('bookings.create', {
      event_type: '30min',
      start: list.slots[i].start,
      offer: list.offer,
      guest_email: guest,
    });
  assert.equal((await book(0)).status, 200);
  // The offer was spent on the first hold: each further hold needs its own listing.
  assert.equal((await book(1)).status, 409);
  assert.equal((await f.api('bookings.create', await request(f))).status, 200);
  assert.equal((await f.api('bookings.create', await request(f))).status, 429);
});

test('cancelling holds does not let a caller mail one stranger after another', async () => {
  const f = fixture();
  const status = async (i) => {
    // Another address each time, as when many people share an assistant.
    const headers = { 'CF-Connecting-IP': '192.0.2.' + i };
    const body = await request(f, { guest_email: 'guest' + i + '@example.test' });
    const made = await f.api('bookings.create', body, headers);
    if (made.status === 200)
      await f.api('bookings.cancel', { booking: made.data.booking }, headers);
    return made.status;
  };
  for (let i = 0; i < 25; i++) assert.equal(await status(i), 200);
  assert.equal(await status(25), 429);
});

test('a pass from the owner books directly for its guest only, and only the owner can issue one', async () => {
  const f = fixture();
  assert.equal(
    (await f.api('passes.issue', { guest_email: guest })).status,
    404,
    'owner operations are not listed to guests',
  );
  const pass = await f.api('passes.issue', { guest_email: guest, days: 7 }, f.ownerHeaders);
  assert.equal(pass.status, 200);
  const other = await f.api(
    'bookings.create',
    await request(f, { pass: pass.data.pass, guest_email: 'other@example.test' }),
  );
  assert.equal(other.status, 403);
  const direct = await f.api('bookings.create', await request(f, { pass: pass.data.pass }));
  assert.equal(direct.data.status, 'confirmed');
  assert.equal(f.events.size, 1);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['confirmed'],
  );
  f.advance(8 * 24 * 60 * MIN);
  assert.equal(
    (await f.api('bookings.create', await request(f, { pass: pass.data.pass }))).status,
    403,
  );
  const listed = await f.api('bookings.list', { from: '2026-12-01T00:00:00Z' }, f.ownerHeaders);
  assert.deepEqual(
    listed.data.bookings.map((b) => [b.status, b.channel]),
    [['confirmed', 'api']],
  );
});

test('booking rules decide per channel: agents off, agents direct, and the web page asking for confirmation', async () => {
  const types = {
    owner_zone: 'America/Chicago',
    defaults: { ...(await import('./support.js')).policy },
    event_types: { intro: { minutes: 30 } },
  };
  const off = fixture({ policies: { ...types, bookings: { agents: 'off' } } });
  const list = (await off.api('availability.list', { event_type: 'intro' })).data;
  const input = {
    event_type: 'intro',
    start: list.slots[0].start,
    offer: list.offer,
    guest_email: guest,
  };
  assert.equal((await off.api('bookings.create', input)).status, 403);

  const direct = fixture({ policies: { ...types, bookings: { agents: 'direct' } } });
  const open = (await direct.api('availability.list', { event_type: 'intro' })).data;
  assert.equal(
    (
      await direct.api('bookings.create', {
        ...input,
        start: open.slots[0].start,
        offer: open.offer,
      })
    ).data.status,
    'confirmed',
  );

  const careful = fixture({ policies: { ...types, bookings: { web: 'confirm' } } });
  const page = await careful.call('/intro');
  const offer = page.data.match(/name="offer" value="([^"]+)"/)[1],
    start = page.data.match(/name="start" value="(\d+)"/)[1];
  const result = await careful.form('/intro', { action: 'book', email: guest, start, offer });
  assert.equal(result.status, 303);
  assert.match((await careful.call(result.headers.get('Location'))).data, /Confirm this booking/);
  assert.equal(careful.events.size, 0);
});

test('reschedule and cancel over REST keep the original time until the move is confirmed', async () => {
  const f = fixture();
  const pass = (await f.api('passes.issue', { guest_email: guest }, f.ownerHeaders)).data.pass;
  const booked = (await f.api('bookings.create', await request(f, { pass }))).data;
  const options = (await f.api('availability.list', { booking: booked.booking, week: 1 })).data;
  const wrong = await f.api('bookings.reschedule', {
    booking: booked.booking,
    start: options.slots[0].start,
    offer: 'forged~x',
  });
  assert.equal(wrong.status, 400);
  const moved = await f.api('bookings.reschedule', {
    booking: booked.booking,
    start: options.slots[0].start,
    offer: options.offer,
  });
  assert.equal(moved.data.start, options.slots[0].start);
  assert.equal(moved.data.booking, booked.booking, 'the token survives a move');
  assert.equal(
    (await f.api('bookings.cancel', { booking: booked.booking })).data.status,
    'cancelled',
  );
  assert.equal(
    (await f.api('bookings.cancel', { booking: booked.booking })).data.status,
    'cancelled',
  );
  assert.equal(f.events.size, 0);
  assert.equal(
    (
      await f.api('bookings.get', {
        booking: booked.booking.replace(/\.(.)/, (_, c) => '.' + (c === 'A' ? 'B' : 'A')),
      })
    ).status,
    404,
  );
  assert.equal(origin + '/manage/' + booked.booking, booked.manage_url);
});
