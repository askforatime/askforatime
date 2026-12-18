import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './support.js';

test('a failing observer never reaches the caller, and is logged without guest details', async (t) => {
  const pending = [];
  const f = fixture({ options: { defer: (work) => pending.push(work) } });
  const logged = t.mock.method(console, 'error', () => {});
  f.app.runner.observe(() => {
    throw Error('Slack is down');
  });
  await f.api('event-types.list', {});
  assert.equal(pending.length, 0, 'queries are not observed');
  const page = (await f.api('availability.list', { event_type: '30min' })).data;
  const booked = await f.api('bookings.create', {
    event_type: '30min',
    start: page.slots[0].start,
    offer: page.offer,
    guest_email: 'guest@example.test',
  });
  assert.equal(booked.status, 200);
  await Promise.all(pending);
  const lines = logged.mock.calls
    .map((c) => c.arguments.join(' '))
    .filter((l) => l.startsWith('Observer'));
  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.match(line, /bookings\.create.*Slack is down/);
  assert.doesNotMatch(line, /guest@example\.test/);
});
