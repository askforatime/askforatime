import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, guest } from './support.js';
import { chatPage } from '../scripts/chat/build.mjs';
import { bookingCard, pickerCard } from '../src/surfaces/chat/cards.js';
import { Newest } from '../src/surfaces/chat/newest.js';

const rpc = async (f, method, params) =>
  (await f.call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params } })).data;
const list = async (f, input = {}) =>
  (await f.api('availability.list', { event_type: '30min', ...input })).data;
const zone = 'America/Chicago';

test('the chat view is built from its sources', async () => {
  assert.equal(
    readFileSync(new URL('../src/surfaces/chat/page.js', import.meta.url), 'utf8'),
    await chatPage(),
    'Run node scripts/chat/build.mjs',
  );
});

test('the tools that list times or touch a booking point at a view the server has', async () => {
  const f = fixture();
  const { tools } = (await rpc(f, 'tools/list')).result;
  const viewed = tools.filter((tool) => tool._meta);
  assert.deepEqual(viewed.map((tool) => tool.name).sort(), [
    'availability_list',
    'bookings_cancel',
    'bookings_create',
    'bookings_get',
    'bookings_reschedule',
  ]);
  const { uri } = (await rpc(f, 'resources/list')).result.resources[0];
  for (const tool of viewed)
    assert.deepEqual(tool._meta, { ui: { resourceUri: uri }, 'ui/resourceUri': uri });
  const listed = await rpc(f, 'tools/call', {
    name: 'availability_list',
    arguments: { event_type: '30min' },
  });
  assert.equal(listed.result._meta.ui.resourceUri, uri);
  const [page] = (await rpc(f, 'resources/read', { uri })).result.contents;
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.match(page.text, /^<!doctype html>/);
  assert.doesNotMatch(page.text, /\ssrc=|url\(|@import/, 'the page loads nothing');
});

test('a view address from an old conversation still opens, and no other address does', async () => {
  const f = fixture();
  const old = await rpc(f, 'resources/read', { uri: 'ui://askforatime/view-0000000000' });
  assert.equal(old.result.contents[0].uri, 'ui://askforatime/view-0000000000');
  for (const uri of ['ui://elsewhere/view-1', 'file:///etc/passwd', undefined])
    assert.equal((await rpc(f, 'resources/read', { uri })).error.code, -32002);
});

test('the plain theme has no Tim in its chat view', async () => {
  const read = async (THEME) =>
    (await rpc(fixture({ env: { THEME } }), 'resources/read', { uri: 'ui://askforatime/view-1' }))
      .result.contents[0].text;
  assert.match(await read('tim'), /data-brand="tim"/);
  assert.match(await read('plain'), /data-brand="plain"/);
  const { card } = pickerCard({ list: await list(fixture()), zone, canTurn: true, plain: true });
  assert.doesNotMatch(String(card), /<svg/);
});

test('the picker in the chat shows the times the tool listed, in the reader’s zone', async () => {
  const f = fixture(),
    times = await list(f);
  const { card } = pickerCard({ list: times, zone: 'Asia/Tokyo', canTurn: true });
  const starts = [...String(card).matchAll(/name="start" value="(\d+)"/g)].map((m) => +m[1]);
  assert.deepEqual(
    starts,
    times.slots.map((slot) => Date.parse(slot.start)),
  );
  assert.match(String(card), /Japan Standard Time \(Tokyo\)/);
  assert.match(String(card), /aria-label="Next week"/);
  assert.doesNotMatch(String(card), /type="email"/, 'the assistant asks for the address');
});

test('without tool calls from the page, the picker has no week arrows to press', async () => {
  const { card } = pickerCard({ list: await list(fixture()), zone, canTurn: false });
  assert.doesNotMatch(String(card), /<a class="arrow"/);
});

test('a week with nothing open offers the next one', async () => {
  const times = await list(fixture());
  const { card } = pickerCard({ list: { ...times, slots: [] }, zone, canTurn: true });
  assert.match(String(card), /href="#week-1">Look at the next week/);
});

test('a held booking’s card says nothing is booked and doesn’t offer to confirm', async () => {
  const f = fixture(),
    { slots, offer } = await list(f);
  const booking = (
    await f.api('bookings.create', {
      event_type: '30min',
      start: slots[0].start,
      offer,
      guest_email: guest,
    })
  ).data;
  const held = String(bookingCard({ booking, zone, canCheck: true }));
  assert.match(held, /Check your email to confirm/);
  assert.match(held, /Nothing is on the calendar yet/);
  assert.doesNotMatch(held, /booked|manage\//i);
  const booked = String(bookingCard({ booking: { ...booking, status: 'confirmed' }, zone }));
  assert.match(booked, /You’re booked!/);
});

test('a card escapes what a guest typed', () => {
  const card = bookingCard({
    booking: {
      status: 'confirmed',
      start: '2026-12-15T15:00:00Z',
      minutes: 30,
      guest_email: '"<img src=x>"@example.test',
    },
    zone,
  });
  assert.doesNotMatch(String(card), /<img/);
});

test('when the same times are listed twice, only the newer picker stays', async () => {
  const pair = (about) => {
    const older = [];
    const join = (name, listed) => new Newest(() => older.push(name)).join(about(name), listed);
    join('first', 1000);
    join('second', 2000);
    return new Promise((resolve) => setTimeout(resolve, 100, older));
  };
  const { BroadcastChannel } = globalThis,
    open = [];
  globalThis.BroadcastChannel = class extends BroadcastChannel {
    constructor(name) {
      super(name);
      open.push(this);
    }
  };
  try {
    assert.deepEqual(await pair(() => 'navi'), ['first']);
    open.splice(0).forEach((channel) => channel.close());
    assert.deepEqual(await pair((name) => name), [], 'two people keep a picker each');
  } finally {
    open.forEach((channel) => channel.close());
    globalThis.BroadcastChannel = BroadcastChannel;
  }
});
