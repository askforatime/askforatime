import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fixture, guest, monday, store } from './support.js';

// Produced by the Worker this repository was extracted from (ivannovak-web c752073,
// booking/cloudflare/crypto.js) for BOOKING_KEY = base64('k' x 32).
const TOKEN_FROM_THE_ORIGINAL_WORKER =
  '0123456789abcdef0123456789abcdef.dO8LAmYzGeU2_FDTreVz-FwArvNblAyKV8dQBvpub7o';

/** The ledger exactly as the original Worker created it, with one confirmed booking. */
function originalLedger() {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE bookings(id TEXT PRIMARY KEY, guest TEXT NOT NULL, minutes INTEGER NOT NULL,start INTEGER NOT NULL,state TEXT NOT NULL,target INTEGER,revision INTEGER NOT NULL DEFAULT 0,meet TEXT,retry INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0);' +
      'CREATE INDEX bookings_start ON bookings(start);' +
      'CREATE TABLE reminders(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,receipt TEXT);' +
      'CREATE INDEX reminders_due ON reminders(state,due);' +
      'CREATE TABLE grants(label TEXT PRIMARY KEY,value TEXT NOT NULL);' +
      'CREATE TABLE rates(key TEXT PRIMARY KEY,bucket INTEGER NOT NULL,n INTEGER NOT NULL);' +
      'CREATE TABLE mail(id TEXT NOT NULL,revision INTEGER NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,receipt TEXT,PRIMARY KEY(id,revision));' +
      "ALTER TABLE bookings ADD COLUMN additional TEXT NOT NULL DEFAULT '[]';" +
      "ALTER TABLE bookings ADD COLUMN discussion TEXT NOT NULL DEFAULT '';" +
      "ALTER TABLE bookings ADD COLUMN guest_zone TEXT NOT NULL DEFAULT '';" +
      "ALTER TABLE bookings ADD COLUMN target_zone TEXT NOT NULL DEFAULT '';",
  );
  const start = monday + 2 * 86400000 + 4 * 3600000;
  db.prepare(
    "INSERT INTO bookings(id,guest,minutes,start,state,revision,meet,guest_zone) VALUES(?,?,60,?,'confirmed',1,'https://meet.google.com/abc-defg-hij','Europe/Madrid')",
  ).run(TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0], guest, start);
  db.prepare("INSERT INTO mail VALUES(?,1,'confirmed','sent','r')").run(
    TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0],
  );
  return { db, start };
}

test('a manage link issued by the original Worker still opens, moves and cancels its booking', async () => {
  const { db, start } = originalLedger();
  const f = fixture({ storage: store(db), env: { SURFACES: '' } });
  f.events.set(TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0], {
    id: TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0],
    start: { dateTime: new Date(start).toISOString() },
    end: { dateTime: new Date(start + 3600000).toISOString() },
  });
  const path = '/manage/' + TOKEN_FROM_THE_ORIGINAL_WORKER;
  const page = await f.call(path);
  assert.equal(page.status, 200);
  assert.match(page.data, /Your 60-minute meeting/);
  assert.match(page.data, /Join Google Meet/);

  const picker = (await f.call(path + '?reschedule=1')).data;
  const offer = picker.match(/name="offer" value="([^"]+)"/)[1],
    target = [...picker.matchAll(/name="start" value="(\d+)"/g)]
      .map((m) => +m[1])
      .find((t) => t > start + 86400000);
  assert.equal((await f.form(path, { action: 'move', start: target, offer })).status, 303);
  assert.equal(f.app.row(TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0]).start, target);
  assert.equal((await f.form(path, { action: 'cancel' })).status, 303);
  assert.match((await f.call(path)).data, /Booking canceled/);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['rescheduled', 'cancelled'],
  );
});

test('an existing booking blocks its time for the new surfaces, and old rows keep their event type under named types', async () => {
  const { db, start } = originalLedger();
  const f = fixture({ storage: store(db) });
  const read = await f.api('bookings.get', { booking: TOKEN_FROM_THE_ORIGINAL_WORKER });
  assert.deepEqual(
    [read.data.status, read.data.event_type, read.data.minutes],
    ['confirmed', '60min', 60],
  );
  const open = (await f.api('availability.list', { event_type: '30min' })).data.slots.map((s) =>
    Date.parse(s.start),
  );
  assert.ok(open.length > 0);
  assert.ok(!open.some((t) => t >= start && t < start + 3600000));

  const { policy } = await import('./support.js');
  const renamed = fixture({
    storage: store(originalLedger().db),
    policies: {
      owner_zone: 'America/Chicago',
      defaults: policy,
      event_types: { '30min': { minutes: 30 }, '60min': { minutes: 60 } },
    },
  });
  assert.equal(
    (await renamed.api('bookings.get', { booking: TOKEN_FROM_THE_ORIGINAL_WORKER })).data
      .event_type,
    '60min',
  );
});

test('a retired deployment sends new guests to MOVED_TO and keeps every existing booking manageable', async () => {
  const { db, start } = originalLedger();
  const id = TOKEN_FROM_THE_ORIGINAL_WORKER.split('.')[0],
    path = '/manage/' + TOKEN_FROM_THE_ORIGINAL_WORKER,
    storage = store(db);
  const open = fixture({ storage, env: { SURFACES: '' } });
  const offer = (await open.call('/30min')).data.match(/name="offer" value="([^"]+)"/)[1],
    slot = (await open.call('/30min')).data.match(/name="start" value="(\d+)"/)[1];

  const MOVED_TO = 'https://sam.askforatime.test/';
  const f = fixture({ storage, env: { SURFACES: '', MOVED_TO } });
  f.events.set(id, {
    id,
    start: { dateTime: new Date(start).toISOString() },
    end: { dateTime: new Date(start + 3600000).toISOString() },
  });
  for (const page of ['/', '/30min', '/60min', '/60min/?week=1']) {
    const { status, headers } = await f.call(page);
    assert.deepEqual([status, headers.get('Location')], [303, MOVED_TO], page);
    assert.match(headers.get('Cache-Control'), /no-store/);
  }
  assert.equal((await f.call('/90min')).status, 404);

  // A form opened just before the pages moved still books.
  const booked = await f.form('/30min', { action: 'book', start: slot, offer, email: guest });
  assert.equal(booked.status, 303);
  assert.match(booked.headers.get('Location'), /^\/manage\//);

  assert.match((await f.call(path)).data, /Your 60-minute meeting/);
  const picker = (await f.call(path + '?reschedule=1')).data;
  assert.match(picker, /name="offer"/);
  assert.equal((await f.form(path, { action: 'cancel' })).status, 303);
  assert.match((await f.call(path)).data, /Booking canceled/);
});
