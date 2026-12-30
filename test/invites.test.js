import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, guest, origin } from './support.js';
import { MIN } from '../src/core/schedule.js';

async function invite(f, count = 3, extra = {}) {
  const list = (await f.api('availability.list', { event_type: '30min', week: 1 })).data;
  const starts = list.slots.slice(0, count).map((s) => s.start);
  const made = await f.api(
    'invites.create',
    { event_type: '30min', starts, guest_email: guest, ...extra },
    f.ownerHeaders,
  );
  return { starts, made };
}

test('only the owner can create an invite, and only from open times', async () => {
  const f = fixture();
  const list = (await f.api('availability.list', { event_type: '30min', week: 1 })).data;
  const starts = list.slots.slice(0, 2).map((s) => s.start);
  assert.equal((await f.api('invites.create', { event_type: '30min', starts })).status, 404);
  const closed = '2027-01-03T03:00:00Z';
  assert.equal(
    (
      await f.api(
        'invites.create',
        { event_type: '30min', starts: [...starts, closed] },
        f.ownerHeaders,
      )
    ).status,
    409,
  );
  const six = list.slots.slice(0, 6).map((s) => s.start);
  assert.equal(
    (await f.api('invites.create', { event_type: '30min', starts: six }, f.ownerHeaders)).status,
    422,
  );
  const { made } = await invite(f);
  assert.equal(made.status, 200);
  assert.equal(made.data.starts.length, 3);
  assert.equal(made.data.guest_email, guest);
  assert.ok(made.data.url.startsWith(origin + '/i/i1.'));
});

test("an invite lists only the owner's times, drops a taken one and books directly on the web", async () => {
  const f = fixture();
  const { starts, made } = await invite(f);
  const listed = (await f.api('availability.list', { invite: made.data.invite })).data;
  assert.deepEqual(
    listed.slots.map((s) => s.start),
    starts,
  );
  assert.equal(listed.guest_email, guest);
  // Someone else books the first time on the ordinary page.
  const page = (await f.api('availability.list', { event_type: '30min', week: 1 })).data;
  await f.api('bookings.create', {
    event_type: '30min',
    start: starts[0],
    offer: page.offer,
    guest_email: 'someone@example.test',
    pass: (await f.api('passes.issue', { guest_email: 'someone@example.test' }, f.ownerHeaders))
      .data.pass,
  });
  const html = await (
    await f.app.fetch(new Request(origin + '/i/' + made.data.invite + '?zone=UTC'))
  ).text();
  assert.match(html, /picked some times for you/);
  assert.match(html, new RegExp('value="' + guest.replace('.', '\\.') + '"'));
  assert.equal((html.match(/name="start"/g) ?? []).length, 2);
  const offer = /name="offer" value="([^"]+)"/.exec(html)[1].replaceAll('&amp;', '&');
  const response = await f.form('/i/' + made.data.invite, {
    action: 'book',
    start: String(Date.parse(starts[1])),
    offer,
    email: guest,
  });
  assert.equal(response.status, 303);
  const manage = response.headers.get('Location');
  const booked = await f.api('bookings.get', { booking: manage.split('/').pop() });
  assert.equal(booked.data.status, 'confirmed', 'a guest picking on the web is not held');
});

test('an agent with an invite still books a hold, and a forged or expired invite is refused', async () => {
  const f = fixture();
  const { starts, made } = await invite(f, 2, { days: 1 });
  const listed = (await f.api('availability.list', { invite: made.data.invite })).data;
  const held = await f.api('bookings.create', {
    event_type: '30min',
    start: starts[0],
    offer: listed.offer,
    guest_email: guest,
  });
  assert.equal(held.data.status, 'awaiting_confirmation');
  const [v, body, mac] = made.data.invite.split('.');
  const forged = [v, body.slice(0, -2) + (body.endsWith('AA') ? 'AB' : 'AA'), mac].join('.');
  assert.equal((await f.api('availability.list', { invite: forged })).status, 404);
  assert.equal((await f.app.fetch(new Request(origin + '/i/' + forged))).status, 404);
  f.advance(2 * 24 * 60 * MIN);
  assert.equal((await f.api('availability.list', { invite: made.data.invite })).status, 410);
});
