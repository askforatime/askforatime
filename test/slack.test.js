import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { fixture, origin, policy } from './support.js';
import { Actor } from '../src/operations/actor.js';

const SECRET = 'slack-signing-secret';
const HOOK = 'https://hooks.slack.com/actions/T1/1/abc';
const people = {
  UOWNER: { id: 'UOWNER', tz: 'America/Chicago', profile: { email: 'ivan@example.test' } },
  UDANA: { id: 'UDANA', tz: 'Europe/Madrid', profile: { email: 'dana@example.test' } },
  UBOB: { id: 'UBOB', tz: 'America/New_York', profile: { email: 'bob@example.test' } },
  UNEW: {
    id: 'UNEW',
    tz: 'UTC',
    is_email_confirmed: false,
    profile: { email: 'new@example.test' },
  },
  UBOT: { id: 'UBOT', is_bot: true, profile: {} },
};

/** Slack's Web API and response URLs, in memory. */
function fakeSlack() {
  const calls = [];
  const reply = (body) => new Response(JSON.stringify(body));
  const fetch = async (url, init) => {
    url = String(url);
    if (url.startsWith('https://hooks.slack.com/')) {
      calls.push({ method: 'respond', params: JSON.parse(init.body) });
      return new Response('ok');
    }
    const method = url.replace('https://slack.com/api/', ''),
      params = init.headers['Content-Type'].startsWith('application/x-www-form-urlencoded')
        ? Object.fromEntries(new URLSearchParams(init.body))
        : JSON.parse(init.body);
    calls.push({ method, params });
    if (method === 'users.info')
      return reply(
        people[params.user]
          ? { ok: true, user: people[params.user] }
          : { ok: false, error: 'user_not_found' },
      );
    if (method === 'users.lookupByEmail') {
      const user = Object.values(people).find((p) => p.profile.email === params.email);
      return reply(user ? { ok: true, user } : { ok: false, error: 'users_not_found' });
    }
    return reply({ ok: true, ts: '1.0' });
  };
  return { calls, fetch };
}

function slackFixture({ policies, env = {} } = {}) {
  const slack = fakeSlack(),
    pending = [];
  const f = fixture({
    policies,
    env: {
      OWNER_NAME: 'Ivan',
      SURFACES: 'api,mcp,a2a,slack',
      SLACK_SIGNING_SECRET: SECRET,
      SLACK_BOT_TOKEN: 'xoxb-test',
      SLACK_OWNER_USER: 'UOWNER',
      ...env,
    },
    options: { fetch: slack.fetch, defer: (work) => pending.push(work) },
  });
  const settle = async () => {
    while (pending.length) await pending.shift();
  };
  const signed = async (path, body, { type, secret = SECRET, age = 0, headers = {} } = {}) => {
    const stamp = String(Math.floor(f.app.engine.now() / 1000) - age),
      mac = createHmac('sha256', secret)
        .update('v0:' + stamp + ':' + body)
        .digest('hex');
    const response = await f.app.fetch(
      new Request(origin + path, {
        method: 'POST',
        headers: {
          'Content-Type': type,
          'X-Slack-Request-Timestamp': stamp,
          'X-Slack-Signature': 'v0=' + mac,
          ...headers,
        },
        body,
      }),
    );
    await settle();
    return response;
  };
  const command = (user, text = '') =>
    signed(
      '/slack/commands',
      new URLSearchParams({ user_id: user, team_id: 'T1', text, response_url: HOOK }).toString(),
      { type: 'application/x-www-form-urlencoded' },
    );
  const click = (user, button) =>
    signed(
      '/slack/interactions',
      new URLSearchParams({
        payload: JSON.stringify({
          type: 'block_actions',
          user: { id: user },
          response_url: HOOK,
          actions: [{ action_id: button.action_id, value: button.value }],
        }),
      }).toString(),
      { type: 'application/x-www-form-urlencoded' },
    );
  const event = (inner) =>
    signed(
      '/slack/events',
      JSON.stringify({
        type: 'event_callback',
        authorizations: [{ user_id: 'UTIM' }],
        event: inner,
      }),
      { type: 'application/json' },
    );
  const of = (method) => slack.calls.filter((c) => c.method === method);
  const last = (method) => of(method).at(-1)?.params;
  const buttons = (message) =>
    message.blocks
      .find((b) => b.type === 'actions')
      .elements.filter((e) => e.action_id !== 'open_page');
  const dms = (member) => of('chat.postMessage').filter((c) => c.params.channel === member);
  return { ...f, slack, settle, signed, command, click, event, of, last, buttons, dms };
}
const bookingFrom = (s) => s.app.rows('SELECT * FROM bookings ORDER BY rowid DESC')[0];

test('Slack requests need a fresh, valid signature, and Slack is off unless switched on', async () => {
  const s = slackFixture();
  const body = 'user_id=UDANA&text=';
  const type = 'application/x-www-form-urlencoded';
  assert.equal((await s.signed('/slack/commands', body, { type, secret: 'wrong' })).status, 401);
  assert.equal((await s.signed('/slack/commands', body, { type, age: 600 })).status, 401);
  const unsigned = await s.app.fetch(
    new Request(origin + '/slack/commands', {
      method: 'POST',
      headers: { 'Content-Type': type },
      body,
    }),
  );
  assert.equal(unsigned.status, 401);
  assert.equal(s.slack.calls.length, 0);
  const verify = await s.signed(
    '/slack/events',
    JSON.stringify({ type: 'url_verification', challenge: 'c-123' }),
    { type: 'application/json' },
  );
  assert.deepEqual(await verify.json(), { challenge: 'c-123' });

  const off = slackFixture({ env: { SURFACES: 'api,mcp,a2a' } });
  assert.equal((await off.signed('/slack/commands', body, { type })).status, 404);
  const noSecret = slackFixture({ env: { SLACK_SIGNING_SECRET: '' } });
  assert.equal((await noSecret.signed('/slack/commands', body, { type })).status, 404);
});

test('/askforatime shows me three times, on three days, in my own zone', async () => {
  const s = slackFixture();
  assert.equal((await s.command('UDANA')).status, 200);
  const answer = s.last('respond');
  assert.equal(answer.response_type, 'ephemeral');
  const times = s.buttons(answer);
  assert.equal(times.length, 3);
  const days = new Set(times.map((b) => new Date(JSON.parse(b.value).s).toDateString()));
  assert.equal(days.size, 3);
  for (const b of times) assert.equal(JSON.parse(b.value).u, 'UDANA');
  assert.match(answer.blocks[2].elements[0].text, /Europe\/Madrid|Europe\/Madrid|Madrid/);
  // Monday 2026-12-14 12:00Z: the first open time is 09:00 in Chicago, 16:00 in Madrid.
  assert.equal(times[0].text.text, 'Mon, Dec 14, 4:00 PM');
  const page = answer.blocks[1].elements.find((e) => e.action_id === 'open_page');
  assert.equal(page.url, origin + '/30min');
  assert.match(answer.blocks[2].elements[0].text, /`60min`/);
});

test('offering @dana times in a channel: only Dana can take one, and it books her Slack address', async () => {
  const s = slackFixture();
  await s.command('UOWNER', '<@UDANA|dana> 60min');
  const offer = s.last('respond');
  assert.equal(offer.response_type, 'in_channel');
  assert.match(offer.blocks[0].text.text, /Hi <@UDANA>!.*Ivan.*60-minute meeting/);
  const [first] = s.buttons(offer);

  await s.click('UBOB', first);
  assert.match(s.last('respond').text, /someone else/);
  assert.equal(s.last('respond').replace_original, false);
  assert.equal(s.app.rows('SELECT * FROM bookings').length, 0);

  await s.click('UDANA', first);
  const row = bookingFrom(s);
  assert.equal(row.guest, 'dana@example.test');
  assert.equal(row.channel, 'slack');
  assert.equal(row.agent, '');
  assert.equal(row.state, 'confirmed');
  assert.equal(row.start, JSON.parse(first.value).s);
  const done = s.last('respond');
  assert.equal(done.replace_original, true);
  assert.match(done.blocks[0].text.text, /Done! <@UDANA> and Ivan are meeting <!date\^/);
  assert.doesNotMatch(
    JSON.stringify(done),
    /manage/,
    'the public message never carries the manage link',
  );

  const [toDana] = s.dms('UDANA');
  assert.match(JSON.stringify(toDana.params), /\/manage\//);
  assert.match(toDana.params.blocks[0].text.text, /all set with Ivan/);
  const [toOwner] = s.dms('UOWNER');
  assert.match(toOwner.params.blocks[0].text.text, /New booking! <@UDANA>.*via slack/);

  // A second click on the same button cannot book twice.
  await s.click('UDANA', first);
  assert.equal(s.app.rows('SELECT * FROM bookings').length, 1);
  assert.match(s.last('respond').blocks[0].text.text, /Oops, that one just went/);
});

test('a time taken since it was offered gets fresh times instead of a booking', async () => {
  const s = slackFixture();
  await s.command('UDANA');
  const [first] = s.buttons(s.last('respond'));
  const list = (await s.api('availability.list', { event_type: '30min' })).data;
  await s.api('bookings.create', {
    event_type: '30min',
    start: new Date(JSON.parse(first.value).s).toISOString(),
    offer: list.offer,
    guest_email: 'someone@example.test',
    pass: undefined,
  });
  const before = s.app.rows('SELECT * FROM bookings').length;
  await s.click('UDANA', first);
  assert.equal(s.app.rows('SELECT * FROM bookings').length, before);
  const fresh = s.last('respond');
  assert.equal(fresh.replace_original, true);
  assert.match(fresh.blocks[0].text.text, /fresh times/);
  assert.ok(s.buttons(fresh).every((b) => b.value !== first.value));
});

test('without a confirmed address on Slack, I am sent to the booking page', async () => {
  const s = slackFixture();
  await s.command('UNEW');
  await s.click('UNEW', s.buttons(s.last('respond'))[0]);
  assert.match(s.last('respond').text, /can’t see your email/);
  assert.equal(s.app.rows('SELECT * FROM bookings').length, 0);
  await s.command('UOWNER', '<@UBOT>');
  assert.match(s.last('respond').text, /not bots/);
});

test('an agent booking stays held: the guest gets a DM that links to the page, and Slack cannot confirm it', async () => {
  const s = slackFixture();
  const list = (await s.api('availability.list', { event_type: '30min' })).data;
  const { data: held } = await s.api('bookings.create', {
    event_type: '30min',
    start: list.slots[0].start,
    offer: list.offer,
    guest_email: 'dana@example.test',
    agent: 'Dana’s <assistant>',
  });
  assert.equal(held.status, 'awaiting_confirmation');
  await s.settle();
  const [toDana] = s.dms('UDANA');
  assert.match(toDana.params.blocks[0].text.text, /\*Dana’s &lt;assistant&gt;\* asked for/);
  const link = toDana.params.blocks[1].elements[0];
  assert.equal(link.url, held.manage_url);
  assert.equal(link.text.text, 'Review and confirm');
  const [toOwner] = s.dms('UOWNER');
  assert.match(
    toOwner.params.blocks[0].text.text,
    /offered .* via api .*waiting for them to confirm/,
  );

  // No Slack actor can take the web-only step, even one acting for themself.
  const confirm = s.app.registry.get('bookings.confirm');
  const runner = s.app.slack.runner;
  await assert.rejects(runner.run(confirm, { booking: held.booking }, Actor.slackPerson()), {
    status: 403,
  });
  await assert.rejects(
    runner.run(confirm, { booking: held.booking }, Actor.slackPerson({ owner: true })),
    { status: 403 },
  );
  assert.equal(bookingFrom(s).state, 'held');

  // The guest confirms on the page, and Tim follows up in Slack.
  const response = await s.form(new URL(held.manage_url).pathname, { action: 'confirm' });
  assert.ok(response.status < 400);
  await s.settle();
  assert.equal(bookingFrom(s).state, 'confirmed');
  assert.match(s.dms('UDANA').at(-1).params.blocks[0].text.text, /all set with Ivan/);
  assert.match(s.dms('UOWNER').at(-1).params.blocks[0].text.text, /<@UDANA> confirmed/);
});

test('owner commands answer only the owner, privately', async () => {
  const s = slackFixture();
  await s.command('UDANA', 'bookings');
  assert.match(s.last('respond').text, /Only Ivan/);
  await s.command('UDANA', 'pass <@UBOB>');
  assert.match(s.last('respond').text, /Only Ivan/);

  await s.command('UOWNER', 'pass <@UBOB|bob> 7');
  const issued = s.last('respond');
  assert.equal(issued.response_type, 'ephemeral');
  const pass = issued.blocks[1].text.text.replaceAll('`', '');
  const list = (await s.api('availability.list', { event_type: '30min' })).data;
  const { data: booked } = await s.api('bookings.create', {
    event_type: '30min',
    start: list.slots[0].start,
    offer: list.offer,
    guest_email: 'bob@example.test',
    agent: 'Bob’s agent',
    pass,
  });
  assert.equal(booked.status, 'confirmed');

  await s.command('UOWNER', 'bookings');
  const listing = s.last('respond');
  assert.equal(listing.response_type, 'ephemeral');
  assert.match(listing.blocks[0].text.text, /<@UBOB> · confirmed · via api \(Bob’s agent\)/);
  await s.command('UOWNER', 'help');
  assert.match(s.last('respond').blocks[0].text.text, /Just for you/);
  await s.command('UDANA', 'help');
  assert.doesNotMatch(s.last('respond').blocks[0].text.text, /Just for you/);
});

test('a mention answers in its thread, and a DM answers in the DM', async () => {
  const s = slackFixture();
  await s.event({
    type: 'app_mention',
    user: 'UBOB',
    channel: 'C1',
    ts: '10.1',
    thread_ts: '9.0',
    text: '<@UTIM> times for <@UDANA>',
  });
  const posted = s.last('chat.postMessage');
  assert.equal(posted.channel, 'C1');
  assert.equal(posted.thread_ts, '9.0');
  assert.match(posted.blocks[0].text.text, /Hi <@UDANA>/);

  await s.event({
    type: 'app_mention',
    user: 'UBOB',
    channel: 'C1',
    ts: '11.1',
    text: '<@UTIM> help',
  });
  const help = s.last('chat.postEphemeral');
  assert.equal(help.user, 'UBOB');
  assert.equal(help.thread_ts, '11.1');

  await s.event({
    type: 'message',
    channel_type: 'im',
    user: 'UBOB',
    channel: 'D1',
    ts: '12.1',
    text: 'find me a time',
  });
  const dm = s.last('chat.postMessage');
  assert.equal(dm.channel, 'D1');
  assert.equal(JSON.parse(s.buttons(dm)[0].value).u, 'UBOB');

  const count = s.slack.calls.length;
  await s.event({
    type: 'message',
    channel_type: 'im',
    user: 'UBOB',
    bot_id: 'B1',
    channel: 'D1',
    ts: '13',
    text: 'loop',
  });
  await s.signed(
    '/slack/events',
    JSON.stringify({
      type: 'event_callback',
      event: { type: 'app_mention', user: 'UBOB', channel: 'C1', ts: '1', text: 'hi' },
    }),
    { type: 'application/json', headers: { 'X-Slack-Retry-Num': '1' } },
  );
  assert.equal(s.slack.calls.length, count, 'bot messages and retries are ignored');
});

test('bookings.slack in the policy can hold Slack bookings for email confirmation, or turn them off', async () => {
  const named = (slack) => ({
    owner_zone: policy.owner_zone,
    defaults: { ...policy, owner_zone: undefined },
    event_types: { intro: { minutes: 30, title: 'Introductory call' } },
    bookings: { slack },
  });
  const held = slackFixture({ policies: named('confirm') });
  await held.command('UDANA');
  await held.click('UDANA', held.buttons(held.last('respond'))[0]);
  assert.equal(bookingFrom(held).state, 'held');
  assert.match(held.last('respond').blocks[0].text.text, /holding .* Check your email/);
  assert.equal(held.sent.at(-1).to, 'dana@example.test');

  const off = slackFixture({ policies: named('off') });
  await off.command('UDANA');
  await off.click('UDANA', off.buttons(off.last('respond'))[0]);
  assert.equal(off.app.rows('SELECT * FROM bookings').length, 0);
  assert.match(off.last('respond').text, /booking page/);
});

test('three times land on three days, even when each week has only one open day', async () => {
  const mondays = {
    30: { ...policy, weekly_hours: { mon: [['09:00', '16:00']] }, horizon_days: 60 },
  };
  const s = slackFixture({ policies: mondays });
  await s.command('UDANA');
  const offer = s.last('respond');
  const days = s.buttons(offer).map((b) => new Date(JSON.parse(b.value).s).toDateString());
  assert.equal(new Set(days).size, 3);
  assert.ok(days.every((d) => d.startsWith('Mon')));
  // A click on a time two weeks out still books it.
  await s.click('UDANA', s.buttons(offer)[2]);
  assert.equal(bookingFrom(s).state, 'confirmed');
});

test('the wording fits: one length, the owner sees times to share, and Tim’s face is optional', async () => {
  const s = slackFixture();
  await s.command('UDANA');
  const plain = s.last('respond').blocks[0].text.text;
  assert.match(plain, /^Here are three times I found to meet Ivan for a \*30-minute meeting\*\.$/);
  assert.doesNotMatch(plain, /alarm_clock|\(30 min\)/);

  await s.command('UOWNER');
  const own = s.last('respond');
  assert.match(own.blocks[0].text.text, /three open times you could share/);
  assert.doesNotMatch(JSON.stringify(own), /meet Ivan|book_/);
  assert.match(own.blocks[1].elements[0].text, /\/askforatime @someone/);

  const named = slackFixture({
    env: { SLACK_TIM_EMOJI: ':tim:' },
    policies: {
      owner_zone: policy.owner_zone,
      defaults: { ...policy, owner_zone: undefined },
      event_types: { intro: { minutes: 30, title: 'Introductory call' } },
    },
  });
  await named.command('UDANA');
  assert.match(
    named.last('respond').blocks[0].text.text,
    /^:tim: Here are three times .* \*Introductory call\* \(30 min\)\.$/,
  );
});
