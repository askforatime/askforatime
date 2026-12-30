import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeProvider, fixture, monday, store } from './support.js';
import { Directory } from '../src/hosted/directory.js';
import {
  REQUEST_LIMITS,
  RequestLimits,
  guestKey,
  sendCeilingNotice,
} from '../src/hosted/limits.js';
import { linkNamed } from '../src/hosted/names.js';
import { ASKS_PER_LINK, HostedOwner } from '../src/hosted/owner.js';
import { SharedMcp } from '../src/hosted/shared-mcp.js';

const env = {
  HOSTED_KEY: btoa('h'.repeat(32)),
  HOSTED_DOMAIN: 'askforatime.test',
  APP_HOST: 'my.askforatime.test',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'tim@askforatime.test',
  SUPPORT_EMAIL: 'hello@askforatime.test',
};
const HOME = 'https://mcp.askforatime.test';
const message = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params });

/** The shared address in front of real owners, each with a plan, by link name. */
async function shared(...names) {
  const time = { now: monday },
    clock = () => time.now,
    directory = new Directory(store().sql),
    limits = new RequestLimits(store().sql, clock),
    owners = new Map(),
    alerts = [],
    deferred = [];
  for (const name of names) {
    const { provider, sent } = fakeProvider();
    const owner = new HostedOwner(store(), env, { provider, clock });
    await owner.signIn({
      id: 'id-' + name,
      name,
      email: name + '@example.test',
      subject: name,
      displayName: name,
      refresh: 'r',
    });
    owner.billing({ status: 'active' });
    directory.claim(name, 'id-' + name);
    owners.set('id-' + name, Object.assign(owner, { sent }));
  }
  const address = new SharedMcp({
    env,
    directory,
    limits,
    owner: (id) => owners.get(id),
    alert: async () => alerts.push(time.now),
    defer: (work) => deferred.push(work),
  });
  const fetch = (path, init) => address.fetch(new Request(HOME + path, init), new URL(HOME + path));
  const rpc = async (body, headers) =>
    (
      await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    ).json();
  const call = async (name, args, headers) =>
    (await rpc(message('tools/call', { name, arguments: args }), headers)).result;
  /** Lists next week's times and asks for one of them. */
  const ask = async (calendar, guest_email, n = 0) => {
    const { offer, slots } = (
      await call('availability_list', { calendar, event_type: '30min', week: 1 })
    ).structuredContent;
    return call('bookings_create', {
      calendar,
      event_type: '30min',
      offer,
      start: slots[n].start,
      guest_email,
    });
  };
  return { address, fetch, rpc, call, ask, owners, limits, alerts, deferred, time };
}

test('the shared address offers what a link offers a guest, plus whose calendar it is', async () => {
  const s = await shared('sam');
  const link = fixture();
  const own = (await link.call('/mcp', { method: 'POST', body: message('tools/list') })).data.result
    .tools;
  const { tools } = (await s.rpc(message('tools/list'))).result;
  assert.ok(tools.length > 0);
  const without = tools.map((tool) => {
    const { calendar, ...properties } = tool.inputSchema.properties;
    assert.equal(calendar.type, 'string');
    assert.equal(tool.inputSchema.required[0], 'calendar');
    return {
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties,
        required: tool.inputSchema.required.slice(1),
      },
    };
  });
  assert.deepEqual(without, own);
});

test('a link is named by its name, its host or an address pasted from it', () => {
  const at = (text) => linkNamed(text, 'askforatime.test');
  for (const text of [
    'sam',
    ' Sam ',
    'sam.askforatime.test',
    'https://sam.askforatime.test/30min?week=1',
    'http://SAM.askforatime.test/i/i1.abc.def',
  ])
    assert.deepEqual(at(text), { name: 'sam' }, text);
  assert.deepEqual(at('https://book.example.test/intro'), { elsewhere: 'book.example.test' });
  assert.deepEqual(at('askforatime.test.evil.test'), { elsewhere: 'askforatime.test.evil.test' });
  for (const text of [
    '',
    'mcp',
    'my.askforatime.test',
    'askforatime.test',
    'sam@example.test',
    '//',
    'a b',
  ])
    assert.deepEqual(at(text), { name: '' }, text);
});

test('a call reaches the named owner only, and the guest still has to confirm', async () => {
  const s = await shared('sam', 'ana');
  const about = await s.call('service_describe', { calendar: 'ana' });
  assert.equal(about.structuredContent.owner, 'ana');
  const held = (await s.ask('sam', 'dana@example.test')).structuredContent;
  assert.equal(held.status, 'awaiting_confirmation');
  assert.match(held.manage_url, /^https:\/\/sam\.askforatime\.test\/manage\//);
  assert.deepEqual(
    s.owners.get('id-sam').sent.map((m) => m.kind),
    ['confirm'],
  );
  assert.equal(s.owners.get('id-ana').sent.length, 0);
  const read = await s.call('bookings_get', { calendar: 'sam', booking: held.booking });
  assert.equal(read.structuredContent.status, 'awaiting_confirmation');
  const wrong = await s.call('bookings_get', { calendar: 'ana', booking: held.booking });
  assert.match(wrong.content[0].text, /Booking not found/);
});

test('an owner key does nothing at the shared address', async () => {
  const s = await shared('sam');
  const key = { Authorization: 'Bearer ' + s.owners.get('id-sam').record.ownerToken };
  const answer = await s.call('bookings_list', { calendar: 'sam' }, key);
  assert.equal(answer.isError, true);
  assert.match(answer.content[0].text, /Unknown tool/);
  assert.match(
    (await s.owners.get('id-sam').ask('bookings.list', {})).refusal.message,
    /Unknown operation/,
  );
});

test('a missing, unknown, paused or self-hosted calendar gets a sentence to pass on', async (t) => {
  const s = await shared('sam');
  const network = t.mock.method(globalThis, 'fetch', async () => assert.fail('nothing is fetched'));
  const said = async (calendar) => {
    const answer = await s.call('service_describe', { calendar });
    assert.equal(answer.isError, true);
    return answer.content[0].text;
  };
  assert.match(await said(undefined), /Say whose calendar/);
  assert.match(await said('nobody'), /no link by that name/);
  assert.match(await said('https://book.example.test/intro'), /https:\/\/book\.example\.test\/mcp/);
  s.owners.get('id-sam').update({ paused: true });
  assert.match(await said('sam'), /isn’t taking bookings/);
  assert.equal(network.mock.callCount(), 0);
});

test('one guest is mailed only a few requests, whichever links are asked and however it is spelled', async () => {
  const s = await shared('sam', 'ana', 'lee', 'kim');
  assert.ok((await s.ask('sam', 'dana@example.test')).structuredContent);
  assert.ok((await s.ask('ana', 'Dana+1@example.test')).structuredContent);
  // A request the link refuses mails nobody, so it doesn't count.
  const bad = {
    calendar: 'lee',
    event_type: '30min',
    offer: 'x',
    guest_email: 'dana@example.test',
  };
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await s.call('bookings_create', { ...bad, start: '2026-12-22T15:00:00Z' })).isError,
      true,
    );
  assert.ok((await s.ask('lee', 'dana+2@example.test')).structuredContent);
  const fourth = await s.ask('kim', 'dana@example.test');
  assert.equal(fourth.isError, true);
  assert.match(fourth.content[0].text, /This guest has been sent several requests/);
  assert.equal(s.owners.get('id-kim').sent.length, 0);
  assert.ok((await s.ask('kim', 'someone@example.test')).structuredContent);
});

test('gmail dots are one mailbox, and a value that is no address has no key', async () => {
  const key = (address) => guestKey(env.HOSTED_KEY, address);
  assert.equal(await key('d.a.n.a@gmail.com'), await key('dana+x@gmail.com'));
  assert.notEqual(await key('d.ana@example.test'), await key('dana@example.test'));
  assert.equal(await key('nobody'), null);
  assert.equal(await key(undefined), null);
});

test('the service limit stops requests, tells the operator once and lifts by itself', async () => {
  const s = await shared('sam');
  const { most, window } = REQUEST_LIMITS.find((l) => l.name === 'service');
  for (let i = 0; i < most; i++) assert.ok(s.limits.take('guest-' + i).ticket);
  for (const guest of ['a@example.test', 'b@example.test'])
    assert.match((await s.ask('sam', guest)).content[0].text, /Too many requests right now/);
  await Promise.all(s.deferred);
  assert.equal(s.alerts.length, 1);
  s.time.now += window;
  assert.ok((await s.ask('sam', 'a@example.test')).structuredContent);
});

test('the notice to the operator says what happened, as HTML and as text', async (t) => {
  let mail;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    mail = JSON.parse(init.body);
    return Response.json({ id: 'm1' });
  });
  await sendCeilingNotice(env, monday);
  assert.deepEqual(mail.to, ['hello@askforatime.test']);
  for (const body of [mail.html, mail.text]) {
    assert.match(body, /asked for 200 times in an hour/);
    assert.match(body, /mcp\.askforatime\.test/);
    assert.doesNotMatch(body, /undefined/);
  }
});

test('one busy link is slowed at the shared address without slowing another', async () => {
  const s = await shared('sam', 'ana');
  for (let i = 0; i < ASKS_PER_LINK; i++) await s.owners.get('id-sam').ask('event-types.list', {});
  assert.match(
    (await s.call('event-types_list', { calendar: 'sam' })).content[0].text,
    /Too many requests/,
  );
  assert.ok((await s.call('event-types_list', { calendar: 'ana' })).structuredContent);
});

test('a person who opens the shared address is sent to the guide, and its card names it', async () => {
  const s = await shared();
  assert.equal((await s.fetch('/')).status, 302);
  assert.equal((await s.fetch('/.well-known/oauth-protected-resource')).status, 404);
  const card = await (await s.fetch('/mcp/server-card')).json();
  assert.equal(card.remotes[0].url, HOME + '/mcp');
  assert.ok(card.description.length <= 100 && /link$/.test(card.description), card.description);
});
