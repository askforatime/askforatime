import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, origin } from './support.js';
import { thumbprint } from '../src/surfaces/poppy/identity.js';

const CLIENT = 'https://agent.example.test/agent.json';
const JWKS = 'https://agent.example.test/jwks.json';
const ENDPOINT = origin + '/poppy/conversations';
const enc = new TextEncoder();
const url64 = (data) =>
  Buffer.from(typeof data === 'string' ? enc.encode(data) : new Uint8Array(data)).toString(
    'base64url',
  );

const ES256 = { name: 'ECDSA', namedCurve: 'P-256' };
const PS384 = {
  name: 'RSA-PSS',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-384',
};
async function jws(header, payload, key, alg = 'ES256') {
  const input = url64(JSON.stringify(header)) + '.' + url64(JSON.stringify(payload));
  const params =
    alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSA-PSS', saltLength: 48 };
  return input + '.' + url64(await crypto.subtle.sign(params, key, enc.encode(input)));
}

/** A Personal Agent: client metadata, a key set, a delegated key, and Session JWTs per request. */
async function personalAgent({ rootAlg = 'ES256' } = {}) {
  const root = await crypto.subtle.generateKey(rootAlg === 'ES256' ? ES256 : PS384, true, [
      'sign',
      'verify',
    ]),
    rootJwk = { ...(await crypto.subtle.exportKey('jwk', root.publicKey)), kid: 'root-1' },
    delegated = await crypto.subtle.generateKey(ES256, true, ['sign', 'verify']),
    { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', delegated.publicKey),
    cnf = { kty, crv, x, y },
    documents = new Map([
      [
        CLIENT,
        { client_id: CLIENT, client_name: 'Example Agent', jwks_uri: JWKS, redirect_uris: [] },
      ],
      [JWKS, { keys: [rootJwk] }],
    ]),
    fetched = [];
  const fetcher = async (url, init) => {
    fetched.push({ url, redirect: init?.redirect });
    const body = documents.get(url);
    return body ? new Response(JSON.stringify(body)) : new Response('', { status: 404 });
  };
  const delegation = async (claims = {}, key = root.privateKey) => {
    const iat = Math.floor(f.now() / 1000);
    return jws(
      { alg: rootAlg, typ: 'poppy-delegation+jwt', kid: 'root-1' },
      { iss: CLIENT, cnf: { jwk: cnf }, iat, exp: iat + 3600, jti: crypto.randomUUID(), ...claims },
      key,
      rootAlg,
    );
  };
  const f = fixture({ fetcher, env: { OWNER_NAME: 'Ivan' } });
  let dlg;
  const session = async (method, url, claims = {}, header = {}) => {
    dlg ??= await delegation();
    const target = new URL(url);
    return jws(
      {
        typ: 'poppy-session+jwt',
        alg: 'ES256',
        kid: await thumbprint(cnf),
        poppy_dlg: dlg,
        ...header,
      },
      {
        iss: CLIENT,
        aud: origin,
        sid: 'sid_A1',
        sub: 'usr_1',
        htm: method,
        htu: target.origin + target.pathname,
        iat: Math.floor(f.now() / 1000),
        jti: crypto.randomUUID(),
        ...claims,
      },
      delegated.privateKey,
    );
  };
  const send = async (method, path, body, { claims, header, headers = {}, tamper } = {}) => {
    const url = ENDPOINT + path;
    let token = await session(method, url, claims, header);
    if (tamper) {
      const [h, p, sig] = token.split('.');
      const payload = JSON.parse(Buffer.from(p, 'base64url'));
      token = [h, url64(JSON.stringify({ ...payload, ...tamper })), sig].join('.');
    }
    const response = await f.app.fetch(
      new Request(url, {
        method,
        headers: {
          'Poppy-Session': token,
          'Poppy-Version': '1.0',
          ...(body && { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  return { f, fetched, documents, delegation, send, setDelegation: (d) => (dlg = d), root };
}
const say = (text, extra = {}) => ({ author: { type: 'agent' }, text, ...extra });
const ask = (operation, input, extra = {}) => ({
  author: { type: 'agent' },
  data: { operation, input },
  ...extra,
});
const messages = (read) => read.events.filter((e) => e.type === 'message').map((e) => e.message);

test('poppy.json names the calendar, its conversation endpoint and its APIs, with no sign-in', async () => {
  const f = fixture({ env: { OWNER_NAME: 'Ivan' } });
  const doc = await f.call('/.well-known/poppy.json');
  assert.equal(doc.status, 200);
  assert.equal(doc.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(doc.data.protocol_version, '1.0');
  assert.deepEqual(doc.data.organization, { name: 'Ivan', domain: 'book.example.test' });
  assert.equal(doc.data.agent.protocols[0].type, 'poppy');
  assert.equal(doc.data.agent.protocols[0].endpoint, ENDPOINT);
  assert.deepEqual(
    doc.data.apis.map((a) => [a.type, a.url]),
    [
      ['openapi', origin + '/api/v1/openapi.json'],
      ['mcp', origin + '/mcp'],
    ],
  );
  assert.equal(doc.data.auth, undefined);
  // No issuer: protected resource metadata is absent, which 3.2 reads as signed-out only.
  assert.equal((await f.call('/.well-known/oauth-protected-resource')).status, 404);
  assert.match((await f.call('/llms.txt')).data, /poppy\.json/);
  const off = fixture({ env: { SURFACES: 'api,mcp,a2a' } });
  assert.equal((await off.call('/.well-known/poppy.json')).status, 404);
});

test('a conversation starts signed out and the Company Agent explains how to ask', async () => {
  const { send, fetched } = await personalAgent();
  const started = await send('POST', '', {
    id: 'req_1',
    message: say('Can I meet Ivan next week?'),
  });
  assert.equal(started.status, 201);
  const id = started.data.conversation_id;
  assert.match(id, /^[A-Za-z0-9_-]+$/);
  assert.ok(fetched.every((r) => r.redirect === 'manual'));
  const read = await send('GET', '/' + id + '/events');
  assert.equal(read.status, 200);
  assert.deepEqual(
    [
      read.data.working,
      read.data.handoff,
      read.data.responder,
      read.data.closed,
      read.data.has_more,
    ],
    [false, 'none', 'agent', false, false],
  );
  const [mine, reply] = messages(read.data);
  assert.deepEqual([mine.id, mine.role, mine.author.type], ['req_1', 'user', 'agent']);
  assert.equal(reply.role, 'company');
  assert.equal(reply.author.type, 'agent');
  assert.equal(reply.as_of_request, 'req_1');
  assert.match(reply.text, /availability\.list/);
  assert.ok(reply.data.operations.some((o) => o.name === 'bookings.create'));
  assert.ok(!reply.data.operations.some((o) => o.name === 'bookings.list'), 'no owner operations');
  // Reading from the last cursor returns nothing new.
  const again = await send('GET', '/' + id + '/events?cursor=' + read.data.cursor);
  assert.deepEqual(again.data.events, []);
  assert.equal(
    (await send('GET', '/' + id + '/events?cursor=evt_nope')).data.error,
    'invalid_cursor',
  );
});

test('operations in data list times in the shared time zone and book with email confirmation', async () => {
  const { f, send } = await personalAgent();
  const started = await send('POST', '?wait=10', {
    id: 'req_1',
    message: ask(
      'availability.list',
      { event_type: '30min' },
      { context: { time_zone: 'Europe/Madrid' } },
    ),
  });
  assert.equal(started.status, 201);
  const listed = messages(started.data).at(-1).data.result;
  assert.equal(listed.time_zone, 'Europe/Madrid');
  assert.ok(listed.slots.length > 0);
  const id = started.data.conversation_id;
  const booked = await send('POST', '/' + id + '/messages?wait=5&cursor=' + started.data.cursor, {
    id: 'req_2',
    message: ask('bookings.create', {
      event_type: '30min',
      offer: listed.offer,
      start: listed.slots[0].start,
      guest_email: 'guest@example.test',
    }),
  });
  assert.equal(booked.status, 202);
  const [mine, reply] = messages(booked.data);
  assert.equal(mine.id, 'req_2');
  assert.equal(reply.data.result.status, 'awaiting_confirmation');
  assert.match(reply.text, /must open it and confirm/);
  const row = f.app.rows('SELECT channel, agent FROM bookings')[0];
  assert.deepEqual({ ...row }, { channel: 'poppy', agent: 'Example Agent' });
  assert.equal(f.sent.at(-1).agent, 'Example Agent');
  // A refusal comes back as a message, not an HTTP error.
  const refused = await send('POST', '/' + id + '/messages?wait=0&cursor=' + booked.data.cursor, {
    id: 'req_3',
    message: ask('bookings.create', { event_type: 'nope' }),
  });
  assert.equal(refused.status, 202);
  assert.ok(messages(refused.data).at(-1).data.error);
  const owner = await send('POST', '/' + id + '/messages?wait=0&cursor=' + refused.data.cursor, {
    id: 'req_4',
    message: ask('bookings.list', {}),
  });
  assert.equal(messages(owner.data).at(-1).data.error.code, 'not_found');
});

test('asking for a person offers the soonest times to meet the owner instead', async () => {
  const { send } = await personalAgent();
  const id = (
    await send('POST', '', {
      id: 'req_1',
      message: say('Hello', { context: { time_zone: 'America/New_York' } }),
    })
  ).data.conversation_id;
  const handed = await send('POST', '/' + id + '/handoff?wait=5', { id: 'hnd_1' });
  assert.equal(handed.status, 202);
  const states = handed.data.events.filter((e) => e.type === 'state').map((e) => e.handoff);
  assert.deepEqual(states, ['pending', 'none']);
  assert.equal(handed.data.responder, 'agent');
  assert.equal(handed.data.handoff, 'none');
  const offer = messages(handed.data).at(-1);
  assert.match(offer.text, /Ivan is not available to chat live/);
  assert.equal(offer.as_of_request, 'hnd_1');
  assert.ok(offer.data.result.slots.length > 0 && offer.data.result.slots.length <= 5);
  assert.equal(offer.data.result.time_zone, 'America/New_York');
  assert.equal(offer.data.book_with.operation, 'bookings.create');
  assert.equal(offer.data.book_with.input.offer, offer.data.result.offer);
  // Cancelling finds nothing pending; it still answers 202.
  assert.equal((await send('POST', '/' + id + '/handoff/cancel', { id: 'hnd_2' })).status, 202);
});

test('request IDs make retries safe, and conversations belong to one agent and User', async () => {
  const { send } = await personalAgent();
  const body = { id: 'req_1', message: say('Hi') };
  const first = await send('POST', '', body);
  const retry = await send('POST', '', body);
  assert.equal(retry.status, 201);
  assert.equal(retry.data.conversation_id, first.data.conversation_id);
  const id = first.data.conversation_id;
  assert.equal(messages((await send('GET', '/' + id + '/events')).data).length, 2);
  const conflict = await send('POST', '', { id: 'req_1', message: say('Something else') });
  assert.deepEqual([conflict.status, conflict.data.error], [409, 'request_id_conflict']);
  const stranger = await send('GET', '/' + id + '/events', undefined, { claims: { sub: 'usr_2' } });
  assert.deepEqual([stranger.status, stranger.data.error], [404, 'conversation_not_found']);
  const empty = await send('POST', '/' + id + '/messages', {
    id: 'req_2',
    message: { author: { type: 'agent' } },
  });
  assert.deepEqual([empty.status, empty.data.error], [400, 'invalid_request']);
  const noId = await send('POST', '/' + id + '/messages', { message: say('x') });
  assert.equal(noId.data.error, 'invalid_request');
  assert.equal((await send('GET', '/' + id + '/events?wait=soon')).data.error, 'invalid_request');
});

test('closing ends the conversation; a Direct Conversation holds its parent until it closes', async () => {
  const { send } = await personalAgent();
  const parent = (await send('POST', '', { id: 'req_1', message: say('Hi') })).data.conversation_id;
  const asked = await send('POST', '', {
    id: 'dir_0',
    parent_conversation_id: parent,
    user_requested_event_id: 'evt_x',
  });
  assert.equal(asked.data.error, 'invalid_request');
  const direct = await send('POST', '', {
    id: 'dir_1',
    parent_conversation_id: parent,
    message: { author: { type: 'human' }, text: 'Hi, it is me.' },
  });
  assert.equal(direct.status, 201);
  const child = direct.data.conversation_id;
  const blocked = await send('POST', '/' + parent + '/messages', {
    id: 'req_2',
    message: say('More'),
  });
  assert.deepEqual(
    [blocked.status, blocked.data.error, blocked.data.conversation_id],
    [409, 'direct_conversation_open', child],
  );
  const second = await send('POST', '', {
    id: 'dir_2',
    parent_conversation_id: parent,
    message: say('x'),
  });
  assert.equal(second.data.error, 'direct_conversation_open');
  const nested = await send('POST', '', {
    id: 'dir_3',
    parent_conversation_id: child,
    message: say('x'),
  });
  assert.equal(nested.data.error, 'invalid_request');
  assert.equal((await send('POST', '/' + child + '/close', { id: 'cls_1' })).status, 202);
  const parentEvents = (await send('GET', '/' + parent + '/events')).data.events.map((e) => e.type);
  assert.deepEqual(parentEvents.slice(-2), ['direct_opened', 'direct_closed']);
  assert.equal(
    (await send('POST', '/' + parent + '/messages', { id: 'req_3', message: say('Back') })).status,
    202,
  );
  assert.equal((await send('POST', '/' + parent + '/close', { id: 'cls_2' })).status, 202);
  const closed = await send('POST', '/' + parent + '/messages', {
    id: 'req_4',
    message: say('Hello?'),
  });
  assert.deepEqual([closed.status, closed.data.error], [409, 'conversation_closed']);
  assert.equal((await send('POST', '/' + parent + '/close', { id: 'cls_3' })).status, 202);
  const read = await send('GET', '/' + parent + '/events');
  assert.equal(read.data.closed, true);
});

test('the Session header is verified before anything is read or stored', async () => {
  const agent = await personalAgent();
  const { send, f } = agent;
  const bare = await f.app.fetch(
    new Request(ENDPOINT + '/cnv_x/events', { headers: { 'Poppy-Version': '1.0' } }),
  );
  assert.deepEqual([bare.status, (await bare.json()).error], [400, 'invalid_session']);
  for (const claims of [
    { aud: 'https://other.example.test' },
    { htu: ENDPOINT + '/elsewhere' },
    { htm: 'POST' },
    { iat: Math.floor(f.now() / 1000) - 600 },
    { ath: 'abc' },
  ]) {
    const r = await send('GET', '/cnv_x/events', undefined, { claims });
    assert.deepEqual([r.status, r.data.error], [400, 'invalid_session'], JSON.stringify(claims));
  }
  const forged = await send('GET', '/cnv_x/events', undefined, { tamper: { sub: 'usr_2' } });
  assert.equal(forged.data.error, 'invalid_session');
  const wrongKid = await send('GET', '/cnv_x/events', undefined, {
    header: { kid: 'not-the-key' },
  });
  assert.equal(wrongKid.data.error, 'invalid_session');
  agent.setDelegation(await agent.delegation({ exp: Math.floor(f.now() / 1000) - 1 }));
  assert.equal((await send('GET', '/cnv_x/events')).data.error, 'invalid_session');
  agent.setDelegation(await agent.delegation({ exp: Math.floor(f.now() / 1000) + 2 * 86400 }));
  assert.equal((await send('GET', '/cnv_x/events')).data.error, 'invalid_session');
  const stranger = await crypto.subtle.generateKey(ES256, true, ['sign', 'verify']);
  agent.setDelegation(await agent.delegation({}, stranger.privateKey));
  assert.equal((await send('GET', '/cnv_x/events')).data.error, 'invalid_session');
  agent.setDelegation(await agent.delegation());
  assert.deepEqual((await send('GET', '/cnv_x/events')).data.error, 'conversation_not_found');
  const old = await send('GET', '/cnv_x/events', undefined, {
    headers: { 'Poppy-Version': '2.0' },
  });
  assert.deepEqual([old.status, old.data.error], [400, 'version_unsupported']);
  assert.equal(f.app.rows('SELECT count(*) AS n FROM poppy_conversations')[0].n, 0);
});

test('delegations signed with PS384 are accepted too', async () => {
  const { send } = await personalAgent({ rootAlg: 'PS384' });
  assert.equal((await send('POST', '', { id: 'req_1', message: say('Hi') })).status, 201);
});

test('the private trial gate covers Poppy conversations, in Poppy’s error shape', async () => {
  const f = fixture({
    env: { TRIAL_ACCESS_TOKEN: 'trial-secret', TRIAL_GUEST: 'guest@example.test' },
  });
  const r = await f.call('/poppy/conversations', { method: 'POST', body: { id: 'x' } });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'unauthenticated');
});
