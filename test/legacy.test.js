import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BookingApp } from '../src/app.js';
import { Providers } from '../src/core/providers.js';
import { keys } from '../src/core/crypto.js';
import { MIN, grid, dayKey } from '../src/core/schedule.js';
import { reminderDue } from '../src/core/reminders.js';
import { RemoteError } from '../src/core/providers/remote.js';

const origin = 'https://book.example.test',
  guest = 'guest@example.test';
const monday = Date.parse('2026-12-14T12:00:00Z');
const weekdays = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [['09:00', '16:00']]]),
);
const policy = {
  owner_zone: 'America/Chicago',
  weekly_hours: weekdays,
  horizon_days: 14,
  notice_minutes: 30,
  step_minutes: 30,
  buffer_before_minutes: 0,
  buffer_after_minutes: 0,
  daily_limit: 3,
};
function store() {
  const db = new DatabaseSync(':memory:');
  let alarm = null;
  return {
    sql: {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args);
        return { toArray: () => rows };
      },
    },
    transactionSync(f) {
      db.exec('BEGIN');
      try {
        const result = f();
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    async getAlarm() {
      return alarm;
    },
    async setAlarm(v) {
      alarm = v;
    },
  };
}
function fixture(cap = 3, policies) {
  const p = { ...policy, daily_limit: cap };
  const env = {
    PUBLIC_ORIGIN: origin,
    BOOKING_KEY: btoa('k'.repeat(32)),
    POLICY_JSON: JSON.stringify(policies ?? { 30: p, 60: p }),
  };
  const storage = store(),
    events = new Map(),
    sent = [];
  const provider = {
    errors: false,
    writeThenThrow: false,
    async busy() {
      if (this.errors) throw Error('private calendar failure');
      return [...events.values()].map((e) => [
        Date.parse(e.start.dateTime),
        Date.parse(e.end.dateTime),
      ]);
    },
    async get(id) {
      return events.get(id);
    },
    async create(row) {
      const event = {
        id: row.id,
        start: { dateTime: new Date(row.start).toISOString() },
        end: { dateTime: new Date(row.start + row.minutes * MIN).toISOString() },
      };
      events.set(row.id, event);
      if (this.writeThenThrow) {
        this.writeThenThrow = false;
        throw Error('Response lost');
      }
      return event;
    },
    discardable() {
      return false;
    },
    check() {
      return 'https://meet.google.com/abc-defg-hij';
    },
    async invite(row, event, url) {
      event.guest = row.guest;
      event.url = url;
      return event;
    },
    async move(row, event) {
      event.start.dateTime = new Date(row.target).toISOString();
      event.end.dateTime = new Date(row.target + row.minutes * MIN).toISOString();
      return event;
    },
    async cancel(row) {
      events.delete(row.id);
    },
    async mail(row, kind, event, url) {
      sent.push({ kind, to: row.guest, url });
      return 'opaque-provider-receipt';
    },
  };
  let now = monday;
  const options = { provider, clock: () => now };
  const app = new BookingApp(storage, env, options);
  return { app, provider, events, sent, storage, env, options, advance: (t) => (now += t) };
}
const get = (app, path) => app.fetch(new Request(origin + path));
const post = (app, path, fields) =>
  app.fetch(
    new Request(origin + path, {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams(fields),
    }),
  );
async function offers(app, path) {
  const response = await get(app, path),
    body = await response.text();
  assert.equal(response.status, 200, body);
  const offer = body.match(/name="offer" value="([^"]+)"/)?.[1];
  const slots = [...body.matchAll(/name="start" value="(\d+)"/g)].map((m) => +m[1]);
  return { offer, slots, body };
}
for (const minutes of [30, 60]) {
  test(
    minutes + ' minutes end to end with stable management link and no duplicate sends',
    async () => {
      const { app, events, sent } = fixture();
      const path = '/' + minutes + 'min',
        { offer, slots } = await offers(app, path);
      const fields = { action: 'book', email: guest, start: slots[0], offer };
      const result = await post(app, path, fields);
      assert.equal(result.status, 303);
      const manage = result.headers.get('Location');
      assert.match(manage, /^\/manage\/[a-f0-9]{32}\./);
      assert.equal((await post(app, path, fields)).headers.get('Location'), manage);
      assert.equal(events.size, 1);
      const first = [...events.values()][0];
      assert.equal(first.guest, guest);
      assert.equal(
        Date.parse(first.end.dateTime) - Date.parse(first.start.dateTime),
        minutes * MIN,
      );
      assert.match(await (await get(app, manage)).text(), /Join Google Meet/);
      const move = await offers(app, manage + '?reschedule=1');
      const second = move.slots.find((t) => t >= slots[0] + 24 * 60 * MIN);
      assert.equal(
        (await post(app, manage, { action: 'move', start: second, offer: move.offer })).status,
        303,
      );
      assert.equal(Date.parse(events.get(first.id).start.dateTime), second);
      assert.equal((await post(app, manage, { action: 'cancel' })).status, 303);
      assert.match(await (await get(app, manage)).text(), /Booking canceled/);
      assert.equal(events.size, 0);
      assert.deepEqual(
        sent.map((s) => s.kind),
        ['confirmed', 'rescheduled', 'cancelled'],
      );
      assert.ok(sent.every((s) => s.to === guest && s.url === origin + manage));
    },
  );
}
test('concurrent overlapping holds across lengths and independent daily limits', async () => {
  const { app, events } = fixture(1);
  const [a, b] = await Promise.all([offers(app, '/30min'), offers(app, '/60min')]);
  const responses = await Promise.all([
    post(app, '/30min', { action: 'book', email: guest, start: a.slots[0], offer: a.offer }),
    post(app, '/60min', { action: 'book', email: guest, start: b.slots[0], offer: b.offer }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [303, 409]);
  assert.equal(events.size, 1);
  const saved = app.rows('SELECT minutes,start FROM bookings')[0],
    day = dayKey(saved.start, policy.owner_zone);
  const latest = await offers(app, '/' + saved.minutes + 'min');
  assert.ok(latest.slots.every((t) => dayKey(t, policy.owner_zone) !== day));
  const other = await offers(app, '/' + (saved.minutes === 30 ? 60 : 30) + 'min');
  assert.ok(other.slots.some((t) => dayKey(t, policy.owner_zone) === day));
});
test('calendar outage closes availability and rechecks a newly busy slot at submission', async () => {
  const { app, provider, events } = fixture();
  const a = await offers(app, '/30min');
  provider.errors = true;
  const failed = await get(app, '/30min');
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /private calendar failure|name="offer"/);
  provider.errors = false;
  events.set('external', {
    start: { dateTime: new Date(a.slots[0]).toISOString() },
    end: { dateTime: new Date(a.slots[0] + MIN).toISOString() },
  });
  const r = await post(app, '/30min', {
    action: 'book',
    email: guest,
    start: a.slots[0],
    offer: a.offer,
  });
  assert.equal((await get(app, r.headers.get('Location'))).status, 409);
  assert.equal(events.size, 1);
});
test('lost create response survives object restart and uses the existing provider event', async () => {
  const fixtureData = fixture();
  const { app, events, provider, storage, env, options, sent, advance } = fixtureData;
  const a = await offers(app, '/60min');
  provider.writeThenThrow = true;
  const r = await post(app, '/60min', {
    action: 'book',
    email: guest,
    start: a.slots[0],
    offer: a.offer,
  });
  assert.equal((await get(app, r.headers.get('Location'))).status, 202);
  assert.equal(events.size, 1);
  advance(MIN);
  const restarted = new BookingApp(storage, env, options);
  await restarted.alarm();
  assert.equal((await get(restarted, r.headers.get('Location'))).status, 200);
  assert.equal(events.size, 1);
  assert.equal(sent.length, 1);
});
test('the booking page reloads itself while the calendar is updating, and stops once booked', async () => {
  const { app, provider, storage, env, options, advance } = fixture();
  const a = await offers(app, '/30min');
  provider.writeThenThrow = true;
  const r = await post(app, '/30min', {
    action: 'book',
    email: guest,
    start: a.slots[0],
    offer: a.offer,
  });
  const waiting = await get(app, r.headers.get('Location'));
  assert.equal(waiting.status, 202);
  assert.match(await waiting.text(), /<meta http-equiv="refresh" content="3">/);
  advance(MIN);
  const restarted = new BookingApp(storage, env, options);
  await restarted.alarm();
  const booked = await get(restarted, r.headers.get('Location'));
  assert.equal(booked.status, 200);
  assert.doesNotMatch(await booked.text(), /http-equiv="refresh"/);
});
test('a booking step that fails is logged by its stage and reason, never the guest', async (t) => {
  const { app, provider } = fixture();
  const logged = [];
  t.mock.method(console, 'error', (...parts) => logged.push(parts.join(' ')));
  provider.create = async () => {
    throw new RemoteError(403, 'google-calendar', 'forbidden');
  };
  const a = await offers(app, '/30min');
  await post(app, '/30min', { action: 'book', email: guest, start: a.slots[0], offer: a.offer });
  const line = logged.find((l) => l.startsWith('Booking step failed'));
  assert.ok(line, 'the failure is logged');
  assert.match(line, /reserved/);
  assert.match(line, /google-calendar\/403\/forbidden/);
  assert.ok(!line.includes(guest));
});
test('signed offers bind length, listed times, expiry and originating website', async () => {
  const { app, advance, events } = fixture();
  const a = await offers(app, '/30min');
  const form = { action: 'book', email: guest, start: a.slots[0], offer: a.offer };
  assert.equal((await post(app, '/60min', form)).status, 409);
  assert.equal((await post(app, '/30min', { ...form, start: a.slots[0] + MIN })).status, 409);
  assert.equal(
    (
      await app.fetch(
        new Request(origin + '/30min', { method: 'POST', body: new URLSearchParams(form) }),
      )
    ).status,
    403,
  );
  advance(16 * MIN);
  assert.equal((await post(app, '/30min', form)).status, 409);
  assert.equal(events.size, 0);
});
test('working hours follow the owner’s local clock across spring daylight saving time', () => {
  const p = { ...policy, weekly_hours: { sun: [['09:00', '10:00']] } };
  const instants = grid({ 30: p }, 30, Date.parse('2027-03-06T08:00:00Z'), undefined, 14);
  assert.ok(instants.includes(Date.parse('2027-03-07T15:00:00Z')));
  assert.ok(instants.includes(Date.parse('2027-03-14T14:00:00Z')));
});
test('rotated Microsoft grant is encrypted at rest and a restarted adapter uses it', async (t) => {
  const owner = {
    destination: 'organizer@example.test',
    google: [
      { account: 'organizer@example.test', calendars: [{ calendar_id: 'organizer@example.test' }] },
    ],
    outlook: [{ mailbox: 'outlook@example.test' }],
  };
  const tenant = '12345678-1234-1234-1234-123456789abc',
    account = owner.outlook[0].mailbox;
  const clients = { microsoft: { tenant_id: tenant, client_id: 'client' } };
  const grants = {
    ['outlook:' + account]: {
      client: 'client',
      authority: 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token',
      subject: 'person',
      scopes: ['User.Read', 'Calendars.ReadBasic'],
      refresh: 'original-test-refresh',
    },
  };
  const { env, storage } = fixture();
  Object.assign(env, {
    OWNER_CONFIG_JSON: JSON.stringify(owner),
    OAUTH_CLIENTS_JSON: JSON.stringify(clients),
    OAUTH_GRANTS_JSON: JSON.stringify(grants),
  });
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/token')) {
      seen.push(new URLSearchParams(options.body).get('refresh_token'));
      return Response.json({
        token_type: 'Bearer',
        access_token: 'offline-access',
        scope: 'User.Read Calendars.ReadBasic',
        expires_in: 3600,
        refresh_token: 'rotated-test-refresh',
      });
    }
    return Response.json({ id: 'person', mail: account });
  });
  for (let i = 0; i < 2; i++)
    await new Providers(env, storage.sql, keys(env.BOOKING_KEY)).token('outlook', account);
  assert.deepEqual(seen, ['original-test-refresh', 'rotated-test-refresh']);
  assert.doesNotMatch(
    JSON.stringify(storage.sql.exec('SELECT * FROM grants').toArray()),
    /rotated-test-refresh|original-test-refresh/,
  );
});
test('private launch gate protects availability and writes, restricts recipients and opens on token removal', async () => {
  const { app, env, events } = fixture();
  env.TRIAL_ACCESS_TOKEN = 'random-test-token';
  env.TRIAL_GUEST = guest;
  const auth = 'Bearer ' + env.TRIAL_ACCESS_TOKEN;
  const attempt = (path, method, header, fields) =>
    app.fetch(
      new Request(origin + path, {
        method,
        headers: { Origin: origin, Authorization: header },
        ...(fields ? { body: new URLSearchParams(fields) } : {}),
      }),
    );
  for (const p of ['/30min', '/60min']) {
    assert.equal((await get(app, p)).status, 401);
    assert.equal((await attempt(p, 'POST', '', {})).status, 401);
  }
  const basic = 'Basic ' + btoa('trial:' + env.TRIAL_ACCESS_TOKEN);
  assert.equal((await attempt('/30min', 'GET', basic)).status, 200);
  const html = await (await attempt('/60min', 'GET', auth)).text();
  const offer = html.match(/name="offer" value="([^"]+)"/)[1],
    start = html.match(/name="start" value="(\d+)"/)[1];
  const fields = { action: 'book', offer, start, email: 'other@example.test' };
  assert.equal((await attempt('/60min', 'POST', auth, fields)).status, 403);
  assert.equal(events.size, 0);
  assert.equal(
    (
      await attempt('/60min', 'POST', auth, {
        ...fields,
        email: guest,
        additional: 'other@example.test',
      })
    ).status,
    403,
  );
  assert.equal(events.size, 0);
  assert.equal((await attempt('/60min', 'POST', auth, { ...fields, email: guest })).status, 303);
  delete env.TRIAL_ACCESS_TOKEN;
  const pub = await offers(app, '/30min');
  assert.equal(
    (await post(app, '/30min', { ...fields, offer: pub.offer, start: pub.slots[0] })).status,
    303,
  );
});
test('all eight configured calendars are queried, Outlook is paginated and a partly missing response closes availability', async (t) => {
  const accounts = ['writer@example.test', 'family@example.test', 'work@example.test'];
  const groups = [
    [accounts[0]],
    [accounts[1], 'family1', 'family2', 'shared-time', 'ivan'],
    [accounts[2]],
  ];
  const owner = {
    destination: accounts[0],
    google: accounts.map((account, i) => ({
      account,
      calendars: groups[i].map((calendar_id) => ({ calendar_id })),
    })),
    outlook: [{ mailbox: 'outlook@example.test' }],
  };
  const { storage, env } = fixture();
  Object.assign(env, {
    OWNER_CONFIG_JSON: JSON.stringify(owner),
    OAUTH_CLIENTS_JSON: '{}',
    OAUTH_GRANTS_JSON: '{}',
  });
  const provider = new Providers(env, storage.sql, keys(env.BOOKING_KEY));
  provider.token = async (_provider, account) => account;
  const all = new Set(),
    from = new Date(monday).toISOString(),
    to = new Date(monday + 60 * MIN).toISOString();
  let omit = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/freeBusy')) {
      const body = JSON.parse(options.body),
        calendars = {};
      for (const { id } of body.items) {
        all.add(id);
        if (!omit || id !== 'family2')
          calendars[id] = { busy: id === 'family1' ? [{ start: from, end: to }] : [] };
      }
      return Response.json({ timeMin: from, timeMax: to, calendars });
    }
    if (url.includes('/calendarView')) {
      all.add('outlook');
      return Response.json({
        value: [],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/test-next',
      });
    }
    assert.match(url, /test-next$/);
    return Response.json({
      value: [
        {
          isCancelled: false,
          showAs: 'busy',
          start: { dateTime: from.slice(0, -1), timeZone: 'UTC' },
          end: { dateTime: to.slice(0, -1), timeZone: 'UTC' },
        },
      ],
    });
  });
  assert.deepEqual(await provider.busy(monday, monday + 60 * MIN), [
    [monday, monday + 60 * MIN],
    [monday, monday + 60 * MIN],
  ]);
  assert.equal(all.size, 8);
  omit = true;
  await assert.rejects(provider.busy(monday, monday + 60 * MIN), /Provider unavailable/);
});

test('organizer calendar adapter verifies conference and guest, preserves event UID and sends a single RFC invitation', async (t) => {
  const { storage, env } = fixture();
  const destination = 'organizer@example.test';
  const owner = {
    destination,
    google: [{ account: destination, calendars: [{ calendar_id: destination }] }],
    outlook: [{ mailbox: 'outlook@example.test' }],
  };
  Object.assign(env, {
    OWNER_CONFIG_JSON: JSON.stringify(owner),
    OAUTH_CLIENTS_JSON: '{}',
    OAUTH_GRANTS_JSON: '{}',
  });
  const provider = new Providers(env, storage.sql, keys(env.BOOKING_KEY));
  provider.token = async (_provider, account) => {
    assert.equal(account, destination);
    return 'mock-access';
  };
  const row = {
    id: 'b'.repeat(32),
    start: monday,
    minutes: 60,
    revision: 1,
    guest,
    additional: JSON.stringify(['additional@example.test']),
    discussion: 'Compare <drafts>',
    guest_zone: 'America/New_York',
  };
  const meet = 'https://meet.google.com/abc-defg-hij',
    manage = origin + '/manage/private',
    uid = row.id + '@google.com';
  let event,
    gmail = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer mock-access');
    const body = options.body ? JSON.parse(options.body) : null;
    if (url.includes('/gmail/')) {
      gmail++;
      const message = Buffer.from(body.raw, 'base64url').toString();
      assert.match(
        message,
        /^From: organizer@example.test\r\nTo: guest@example.test,\r\n additional@example.test\r\n/,
      );
      const ics = Buffer.from(
        message.match(
          /filename="invitation.ics"\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/,
        )[1],
        'base64',
      ).toString();
      assert.ok(ics.includes('UID:' + uid));
      assert.ok(ics.includes('LOCATION:' + meet));
      return Response.json({ id: 'gmail-receipt' });
    }
    assert.ok(url.includes('organizer%40example.test/events'));
    if (options.method === 'POST') {
      assert.equal(body.id, row.id);
      assert.ok(!body.attendees);
      assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
      event = {
        ...body,
        status: 'confirmed',
        organizer: { email: destination },
        etag: 'etag1',
        iCalUID: uid,
        updated: new Date(monday).toISOString(),
        sequence: 1,
        conferenceData: {
          createRequest: { requestId: row.id, status: { statusCode: 'success' } },
          conferenceSolution: { key: { type: 'hangoutsMeet' } },
          entryPoints: [{ entryPointType: 'video', uri: meet }],
        },
      };
      return Response.json(event);
    }
    assert.equal(options.headers['If-Match'], event.etag);
    assert.ok(url.includes('sendUpdates=all'));
    if (options.method === 'PATCH') {
      event = { ...event, ...body, etag: event.etag + 'n' };
      return Response.json(event);
    }
    assert.equal(options.method, 'DELETE');
    return new Response(null, { status: 204 });
  });
  const organizerEvent = await provider.create(row),
    invited = await provider.invite(row, organizerEvent, manage);
  row.meet = provider.check(row, invited, row.start, { guest: true, manage });
  assert.deepEqual(invited.attendees, [{ email: guest }, { email: 'additional@example.test' }]);
  assert.match(invited.description, /Compare &lt;drafts&gt;/);
  assert.equal(await provider.mail(row, 'confirmed', invited, manage), 'gmail-receipt');
  row.target = monday + 240 * MIN;
  const moved = await provider.move(row, invited, manage);
  assert.equal(moved.iCalUID, uid);
  row.start = row.target;
  await provider.cancel(row, moved, manage);
  assert.equal(gmail, 1);
});

const livePolicy = JSON.parse(
  readFileSync(new URL('../deploy/ivannovak/policy.json', import.meta.url)),
);
test('discussion, additional attendees and guest time zone persist through reschedule; reminder fires once on the new schedule', async () => {
  const { app, advance, sent } = fixture(3, livePolicy);
  const a = await offers(app, '/60min?zone=America/New_York');
  const old = a.slots[0],
    result = await post(app, '/60min', {
      action: 'book',
      email: guest,
      additional: 'a@example.test, A@example.test',
      discussion: 'Discuss the launch',
      offer: a.offer,
      start: old,
    });
  const manage = result.headers.get('Location');
  const [saved] = app.rows('SELECT * FROM bookings');
  assert.equal(saved.guest_zone, 'America/New_York');
  assert.equal(saved.discussion, 'Discuss the launch');
  assert.deepEqual(JSON.parse(saved.additional), ['a@example.test']);
  assert.equal(app.rows('SELECT due FROM reminders')[0].due, old - 1440 * MIN);
  const b = await offers(app, manage + '?reschedule=1&zone=America/Los_Angeles');
  const later = b.slots.find((t) => t >= old + 1440 * MIN);
  assert.equal(
    (await post(app, manage, { action: 'move', start: later, offer: b.offer })).status,
    303,
  );
  assert.equal(app.row(saved.id).guest_zone, 'America/Los_Angeles');
  assert.deepEqual(
    app.rows('SELECT due,revision FROM reminders').map((r) => [r.due, r.revision]),
    [[later - 1440 * MIN, 2]],
  );
  advance(old - 1440 * MIN - monday + 5);
  await app.alarm();
  assert.equal(sent.filter((m) => m.kind === 'reminder').length, 0);
  advance(later - old);
  await app.alarm();
  await app.alarm();
  assert.equal(sent.filter((m) => m.kind === 'reminder').length, 1);
  assert.equal(app.rows('SELECT state FROM reminders')[0].state, 'sent');
});
test('a booking at short notice is reminded an hour before, or not at all, and never along with its confirmation', async () => {
  const start = monday + 3 * 1440 * MIN,
    booked = (hoursAhead, advance = 1440) => {
      const due = reminderDue(start, advance, start - hoursAhead * 60 * MIN);
      return due && (start - due) / MIN;
    };
  assert.deepEqual(
    [72, 25, 24.5, 13, 2, 1.5, 0.5].map((h) => booked(h)),
    [1440, 1440, 60, 60, 60, null, null],
  );
  assert.equal(booked(13, 30), 30);
  assert.equal(booked(13, null), null);

  // The first time offered is three hours away.
  const { app, sent, advance } = fixture(3, {
    30: { ...policy, reminder_minutes: 1440 },
  });
  const offer = await offers(app, '/30min'),
    slot = offer.slots[0];
  assert.equal(slot - monday, 3 * 60 * MIN);
  await post(app, '/30min', { action: 'book', email: guest, start: slot, offer: offer.offer });
  await app.alarm();
  const kinds = () => sent.map((m) => m.kind);
  assert.deepEqual(kinds(), ['confirmed']);
  advance(2 * 60 * MIN);
  await app.alarm();
  assert.deepEqual(kinds(), ['confirmed', 'reminder']);
});
test('cancel retires an unsent reminder and preserves contact details in the guest-selected zone', async () => {
  const { app, sent, advance } = fixture(3, livePolicy);
  const a = await offers(app, '/30min?zone=Europe/London'),
    t = a.slots[0];
  const r = await post(app, '/30min', { action: 'book', email: guest, start: t, offer: a.offer });
  const manage = r.headers.get('Location');
  assert.match(await (await get(app, manage)).text(), /GMT/);
  await post(app, manage, { action: 'cancel' });
  assert.equal(app.rows('SELECT * FROM reminders').length, 0);
  advance(t - monday);
  await app.alarm();
  assert.deepEqual(
    sent.map((s) => s.kind),
    ['confirmed', 'cancelled'],
  );
});

test('availability diagnostics disclose only allowlisted codes to an authenticated private trial', async (t) => {
  const { storage, env, options } = fixture();
  let rawCode = 'invalid_grant';
  const authority = 'https://oauth2.googleapis.com/token',
    account = 'private-account@example.test';
  const owner = {
    destination: account,
    google: [{ account, calendars: [{ calendar_id: account }] }],
    outlook: [{ mailbox: 'outlook@example.test' }],
  };
  Object.assign(env, {
    OWNER_CONFIG_JSON: JSON.stringify(owner),
    OAUTH_CLIENTS_JSON: JSON.stringify({ google: { client_id: 'test-client' } }),
    OAUTH_GRANTS_JSON: JSON.stringify({
      ['google:' + account]: {
        client: 'test-client',
        authority,
        subject: 'private-subject',
        scopes: [],
        refresh: 'private-refresh',
      },
    }),
  });
  t.mock.method(globalThis, 'fetch', async () => {
    return Response.json(
      { error: rawCode, error_description: 'private-event-and-account-information' },
      { status: 400 },
    );
  });
  const p = new Providers(env, storage.sql, keys(env.BOOKING_KEY));
  // This test exercises the Google adapter independently of the Microsoft fixture.
  p.owner.outlook = [];
  const app = new BookingApp(storage, env, { ...options, provider: p });
  const req = (diagnostic, auth) =>
    app.fetch(
      new Request(origin + '/30min', {
        headers: {
          ...(diagnostic ? { 'X-Booking-Diagnostic': '1' } : {}),
          ...(auth ? { Authorization: 'Bearer trial' } : {}),
        },
      }),
    );
  const publicResponse = await req(true, false);
  assert.equal(publicResponse.status, 503);
  assert.equal(publicResponse.headers.get('X-Booking-Diagnostic'), null);
  env.TRIAL_ACCESS_TOKEN = 'trial';
  env.TRIAL_GUEST = guest;
  assert.equal((await req(true, false)).status, 401);
  assert.equal((await req(false, true)).headers.get('X-Booking-Diagnostic'), null);
  assert.equal(
    (await req(true, true)).headers.get('X-Booking-Diagnostic'),
    'google-refresh/400/invalid_grant',
  );
  rawCode = 'private-tenant-information';
  const sanitized = await req(true, true);
  assert.equal(sanitized.headers.get('X-Booking-Diagnostic'), 'google-refresh/400/rejected');
  assert.doesNotMatch(
    await sanitized.text(),
    /private-event|private-subject|private-tenant|private-account/,
  );
});

test('a spring-forward gap on the 30-day horizon preserves all earlier offers', () => {
  // At 02:30 CST on February 12, the same wall time on March 14 does not exist.
  const now = Date.parse('2027-02-12T08:30:00Z');
  const times = grid(livePolicy, 30, now, undefined, 31);
  assert.ok(times.includes(Date.parse('2027-02-15T19:00:00Z')));
  assert.ok(times.includes(Date.parse('2027-03-12T21:30:00Z')));
  assert.ok(times.every((t) => t >= now + 1440 * MIN));
});

test('an ambiguous insert keeps its hold even if the first lookup temporarily misses the busy event', async () => {
  const { app, events, provider, advance } = fixture();
  const a = await offers(app, '/60min');
  provider.writeThenThrow = true;
  const result = await post(app, '/60min', {
    action: 'book',
    email: guest,
    offer: a.offer,
    start: a.slots[0],
  });
  const manage = result.headers.get('Location'),
    id = [...events.keys()][0];
  const getEvent = provider.get;
  provider.get = async () => null;
  advance(MIN);
  await app.alarm();
  assert.equal(app.row(id).state, 'creating');
  assert.equal((await get(app, manage)).status, 202);
  provider.get = getEvent;
  advance(2 * MIN);
  await app.alarm();
  assert.equal(app.row(id).state, 'confirmed');
  assert.equal(events.size, 1);
});
test('a failed Meet request removes the organizer-only event and retries an ambiguous cleanup without creating an invitation', async () => {
  const { app, provider, events, sent, advance } = fixture();
  provider.discardable = () => true;
  provider.discard = async (row, event) => {
    if (event) {
      events.delete(row.id);
      throw Error('lost response');
    }
  };
  const a = await offers(app, '/30min');
  const res = await post(app, '/30min', {
    action: 'book',
    email: guest,
    offer: a.offer,
    start: a.slots[0],
  });
  const manage = res.headers.get('Location');
  assert.equal((await get(app, manage)).status, 202);
  advance(MIN);
  await app.alarm();
  assert.equal((await get(app, manage)).status, 409);
  assert.equal(events.size, 0);
  assert.equal(sent.length, 0);
});
test('a lost move receipt keeps both holds until the actual event location is visible', async () => {
  const { app, provider, events, advance, sent } = fixture();
  const a = await offers(app, '/30min');
  const res = await post(app, '/30min', {
    action: 'book',
    email: guest,
    offer: a.offer,
    start: a.slots[0],
  });
  const manage = res.headers.get('Location'),
    id = [...events.keys()][0],
    old = structuredClone(events.get(id));
  const b = await offers(app, manage + '?reschedule=1'),
    newStart = b.slots[4],
    move = provider.move;
  provider.move = async (...args) => {
    await move(...args);
    throw Error('lost patch receipt');
  };
  await post(app, manage, { action: 'move', offer: b.offer, start: newStart });
  assert.equal(app.row(id).state, 'move_issued');
  const lookup = provider.get;
  provider.get = async () => old;
  advance(MIN);
  await app.alarm();
  assert.equal(app.row(id).state, 'move_issued');
  assert.equal(app.available(a.slots[0], 30), false);
  assert.equal(app.available(newStart, 30), false);
  provider.get = lookup;
  provider.move = move;
  advance(2 * MIN);
  await app.alarm();
  assert.equal(app.row(id).state, 'confirmed');
  assert.equal(app.row(id).start, newStart);
  assert.deepEqual(
    sent.map((m) => m.kind),
    ['confirmed', 'rescheduled'],
  );
});
