import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, guest, origin, policy } from './support.js';
import { AskForATimeCli } from '../cli/askforatime.js';
import { EventTypes } from '../src/core/event-types.js';
import { SURFACE_CATALOG } from '../src/surfaces/catalog.js';
import { McpSurface } from '../src/surfaces/mcp.js';

const rpc = (f, path, method, params) =>
  f
    .call(path, { method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params } })
    .then((r) => r.data);

test('REST, MCP and A2A expose the same operations with the same input, and never the web-only step', async () => {
  const f = fixture();
  const openapi = (await f.call('/api/v1/openapi.json')).data;
  const rest = Object.values(openapi.paths).map((p) => Object.values(p)[0]);
  const tools = (await rpc(f, '/mcp', 'tools/list')).result.tools;
  const skills = (await f.call('/.well-known/agent-card.json')).data.skills;
  const names = [
    'availability.list',
    'bookings.cancel',
    'bookings.create',
    'bookings.get',
    'bookings.reschedule',
    'event-types.list',
    'service.describe',
  ];
  assert.deepEqual(rest.map((o) => o.operationId).sort(), names);
  assert.deepEqual(tools.map((t) => t.name.replace('_', '.')).sort(), names);
  assert.deepEqual(skills.map((s) => s.id).sort(), names);
  for (const tool of tools) {
    const skill = skills.find((s) => s.id === tool.name.replace('_', '.'));
    // The same words, with each operation named as MCP names it.
    assert.deepEqual(tool.inputSchema, McpSurface.worded(skill.inputSchema));
    assert.match(tool.name, /^[a-zA-Z0-9_-]{1,128}$/);
  }
  const create =
    openapi.paths['/api/v1/bookings.create'].post.requestBody.content['application/json'].schema;
  assert.deepEqual(
    McpSurface.worded(create),
    tools.find((t) => t.name === 'bookings_create').inputSchema,
  );
  const owner = (
    await f.call('/mcp', {
      method: 'POST',
      headers: f.ownerHeaders,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })
  ).data;
  assert.deepEqual(
    owner.result.tools
      .map((t) => t.name)
      .filter((n) => !names.includes(n.replace('_', '.')))
      .sort(),
    ['bookings_list', 'invites_create', 'passes_issue'],
  );
});

test('MCP initializes, lists availability and refuses an argument no operation declares', async () => {
  const f = fixture();
  const hello = await rpc(f, '/mcp', 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
  });
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.equal(
    (
      await f.call('/mcp', {
        method: 'POST',
        body: { jsonrpc: '2.0', method: 'notifications/initialized' },
      })
    ).status,
    202,
  );
  const list = await rpc(f, '/mcp', 'tools/call', {
    name: 'availability_list',
    arguments: { event_type: '30min' },
  });
  assert.ok(list.result.structuredContent.slots.length > 0);
  assert.deepEqual(JSON.parse(list.result.content[0].text), list.result.structuredContent);
  const sloppy = await rpc(f, '/mcp', 'tools/call', {
    name: 'availability_list',
    arguments: { event_type: '30min', days: 3 },
  });
  assert.equal(sloppy.result.isError, true);
  assert.match(sloppy.result.content[0].text, /Unknown field: days/);
  assert.equal((await rpc(f, '/mcp', 'prompts/list')).error.code, -32601);
});

test('A2A books through message/send and reports refusals as rejected tasks', async () => {
  const f = fixture();
  const send = (skill, input) =>
    rpc(f, '/a2a', 'message/send', {
      message: { role: 'user', parts: [{ kind: 'data', data: { skill, input } }] },
    });
  const list = (await send('availability.list', { event_type: '60min' })).result;
  assert.equal(list.status.state, 'completed');
  const offer = list.artifacts[0].parts[0].data;
  const made = (
    await send('bookings.create', {
      event_type: '60min',
      start: offer.slots[0].start,
      offer: offer.offer,
      guest_email: guest,
    })
  ).result;
  assert.equal(made.artifacts[0].parts[0].data.status, 'awaiting_confirmation');
  assert.equal(f.app.rows('SELECT channel FROM bookings')[0].channel, 'a2a');
  assert.equal(
    (await send('bookings.create', { event_type: '60min' })).result.status.state,
    'rejected',
  );
  assert.equal((await rpc(f, '/a2a', 'tasks/get', { id: made.id })).error.code, -32001);
});

test('REST uses GET for reads and POST with JSON for writes, and explains each refusal', async () => {
  const f = fixture();
  const describe = await f.api('service.describe');
  assert.equal(describe.data.bookings.from_agents, 'confirm');
  assert.deepEqual(
    describe.data.event_types.map((t) => [t.name, t.minutes, t.booking_page]),
    [
      ['30min', 30, origin + '/30min'],
      ['60min', 60, origin + '/60min'],
    ],
  );
  assert.equal(
    (await f.call('/api/v1/service.describe', { method: 'POST', body: {} })).status,
    405,
  );
  assert.equal((await f.call('/api/v1/bookings.create')).headers.get('Allow'), 'POST');
  const form = await f.app.fetch(
    new Request(origin + '/api/v1/bookings.create', {
      method: 'POST',
      body: new URLSearchParams({ a: 1 }),
    }),
  );
  assert.equal(form.status, 415, 'a cross-site form cannot reach a write');
  const bad = await f.api('bookings.create', {
    event_type: '30min',
    start: 'tomorrow',
    offer: 'x',
    guest_email: 'nobody',
  });
  assert.equal(bad.status, 422);
  assert.deepEqual(Object.keys(bad.data.error.fields), ['start', 'guest_email']);
  assert.equal(
    (await f.call('/api/v1/availability.list?event_type=30min&event_type=60min')).status,
    422,
  );
  assert.equal((await f.api('availability.list', { event_type: 'nope' })).status, 404);
});

test('the booking host leads an agent from any page to every surface', async () => {
  const f = fixture();
  const page = await f.call('/30min');
  assert.match(page.headers.get('Link'), /ai-catalog\.json/);
  const catalog = await f.call('/.well-known/ai-catalog.json');
  assert.equal(catalog.headers.get('Access-Control-Allow-Origin'), '*');
  assert.deepEqual(
    catalog.data.entries.map((e) => e.url),
    [
      origin + '/mcp/server-card',
      origin + '/.well-known/agent-card.json',
      origin + '/api/v1/openapi.json',
    ],
  );
  const card = (await f.call('/mcp/server-card')).data;
  assert.equal(card.name, 'test.example.book/askforatime');
  assert.equal(card.remotes[0].url, origin + '/mcp');
  assert.match((await f.call('/llms.txt')).data, /event_type `60min`/);
});

test('with SURFACES empty the service is the booking pages alone', async () => {
  const f = fixture({ env: { SURFACES: '' } });
  for (const path of [
    '/api/v1/service.describe',
    '/mcp',
    '/a2a',
    '/.well-known/ai-catalog.json',
    '/llms.txt',
    '/.well-known/agent-card.json',
  ])
    assert.equal((await f.call(path)).status, 404, path);
  const page = await f.call('/30min');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('Link'), null);
});

test('the private trial gate covers the machine surfaces too', async () => {
  const f = fixture({ env: { TRIAL_ACCESS_TOKEN: 'trial-secret', TRIAL_GUEST: guest } });
  assert.equal((await f.api('service.describe')).status, 401);
  assert.equal((await f.call('/.well-known/ai-catalog.json')).status, 401);
  assert.equal(
    (await f.api('service.describe', {}, { Authorization: 'Bearer trial-secret' })).status,
    200,
  );
});

test('named event types get their own routes and rules, and reserved names are refused', async () => {
  const policies = {
    owner_zone: 'America/Chicago',
    defaults: policy,
    event_types: {
      intro: { minutes: 30, title: 'Introductory call' },
      'deep-dive': {
        minutes: 90,
        step_minutes: 90,
        daily_limit: 1,
        description: 'Working session',
      },
    },
    bookings: { agents: 'direct' },
  };
  const f = fixture({ policies });
  assert.match((await f.call('/')).data, /href="\/intro">Introductory call</);
  assert.equal((await f.call('/30min')).status, 404);
  const list = (await f.api('availability.list', { event_type: 'deep-dive' })).data;
  assert.equal(Date.parse(list.slots[0].end) - Date.parse(list.slots[0].start), 90 * 60000);
  const booked = (
    await f.api('bookings.create', {
      event_type: 'deep-dive',
      start: list.slots[0].start,
      offer: list.offer,
      guest_email: guest,
    })
  ).data;
  assert.equal(booked.event_type, 'deep-dive');
  const again = (await f.api('availability.list', { event_type: 'deep-dive' })).data;
  const sameDay = again.slots.filter(
    (s) => s.start.slice(0, 10) === list.slots[0].start.slice(0, 10),
  );
  assert.equal(sameDay.length, 0, 'the daily limit belongs to the event type');
  assert.throws(
    () => new EventTypes({ ...policies, event_types: { api: { minutes: 30 } } }),
    /Invalid event type name/,
  );
  assert.throws(
    () => new EventTypes({ ...policies, event_types: { intro: { minutes: 30, colour: 'red' } } }),
    /Unknown event type setting/,
  );
});

test('the CLI is a thin client of REST: it lists operations and runs one from options', async () => {
  const f = fixture();
  const lines = [];
  const cli = new AskForATimeCli({
    fetch: (request) => f.app.fetch(request),
    env: { ASKFORATIME_OWNER_TOKEN: 'owner-secret' },
    out: (line) => lines.push(line),
  });
  assert.equal(await cli.run([origin]), 0);
  assert.ok(lines.some((l) => l.startsWith('passes.issue  --guest_email --days')));
  lines.length = 0;
  assert.equal(await cli.run([origin, 'passes.issue', '--guest_email', guest, '--days', '3']), 0);
  assert.match(JSON.parse(lines[0]).pass, /^p1\./);
  lines.length = 0;
  assert.equal(await cli.run([origin, 'availability.list', '--event_type', 'missing']), 1);
  assert.equal(JSON.parse(lines[0]).error.code, 'not_found');
});

test('an unknown name in SURFACES is a configuration error', () => {
  assert.throws(() => fixture({ env: { SURFACES: 'api,smoke-signals' } }), /smoke-signals/);
});

test('a surface added to the catalog is served, and one that verifies its own requests skips the gates', async () => {
  const seen = [];
  const surfaces = [
    ...SURFACE_CATALOG,
    {
      name: 'hook',
      create: () => ({
        verifiesRequests: true,
        handles: (url) => url.pathname === '/hook',
        fetch: (request, url, actor) => {
          seen.push(actor);
          return new Response('signed');
        },
      }),
    },
  ];
  const f = fixture({
    env: { SURFACES: 'api,hook', TRIAL_ACCESS_TOKEN: 'trial-secret', TRIAL_GUEST: guest },
    surfaces,
  });
  const hook = await f.call('/hook', { method: 'POST' });
  assert.equal(hook.status, 200);
  assert.equal(hook.data, 'signed');
  assert.deepEqual(seen, [undefined]);
  assert.equal((await f.api('service.describe')).status, 401);
  const off = fixture({ env: { SURFACES: 'api' }, surfaces });
  assert.equal((await off.call('/hook', { method: 'POST' })).status, 404);
});

test('every MCP tool has a title and says whether it writes and whether it can mail someone', async () => {
  const f = fixture();
  const { tools } = (
    await f.call('/mcp', {
      method: 'POST',
      headers: f.ownerHeaders,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })
  ).data.result;
  const named = (wanted) =>
    tools
      .filter(wanted)
      .map((t) => t.name)
      .sort();
  for (const t of tools) {
    assert.ok(t.title && t.title === t.annotations.title, t.name);
    assert.equal(t.annotations.destructiveHint, !t.annotations.readOnlyHint, t.name);
  }
  const mails = ['bookings_cancel', 'bookings_create', 'bookings_reschedule'];
  assert.deepEqual(
    named((t) => t.annotations.openWorldHint),
    mails,
  );
  assert.deepEqual(
    named((t) => !t.annotations.readOnlyHint),
    [...mails, 'invites_create', 'passes_issue'],
  );
});

test('assistants that share an address read over MCP and A2A as freely as over REST', async () => {
  const f = fixture();
  const list = { name: 'event-types_list', arguments: {} };
  for (let i = 0; i < 40; i++) assert.ok((await rpc(f, '/mcp', 'tools/call', list)).result);
  // Their calls don't use up the allowance of a person booking from the same address.
  assert.notEqual(
    (await f.call('/api/v1/bookings.create', { method: 'POST', body: {} })).status,
    429,
  );
});

test('an MCP batch carries at most twenty messages', async () => {
  const f = fixture();
  const batch = (n) =>
    f.call('/mcp', {
      method: 'POST',
      body: Array.from({ length: n }, (_, id) => ({ jsonrpc: '2.0', id, method: 'ping' })),
    });
  assert.equal((await batch(20)).data.length, 20);
  assert.equal((await batch(21)).status, 400);
});

/** Checks `value` against the parts of JSON Schema that `src/operations/shape.js` writes. */
function fits(schema, value, at = 'answer') {
  if (schema.type === 'object') {
    assert.equal(typeof value, 'object', at);
    for (const name of schema.required) assert.ok(name in value, at + '.' + name + ' is missing');
    for (const [name, inner] of Object.entries(value)) {
      assert.ok(schema.properties[name], at + '.' + name + ' is not described');
      fits(schema.properties[name], inner, at + '.' + name);
    }
  } else if (schema.type === 'array') {
    assert.ok(Array.isArray(value), at);
    value.forEach((inner, i) => fits(schema.items, inner, at + '[' + i + ']'));
  } else {
    assert.equal(typeof value, schema.type === 'integer' ? 'number' : 'string', at);
    if (schema.enum) assert.ok(schema.enum.includes(value), at + ' is ' + value);
  }
}

test('MCP describes every answer it gives, in its own tool names and without instructions', async () => {
  const f = fixture();
  const ask = async (method, params) =>
    (
      await f.call('/mcp', {
        method: 'POST',
        headers: f.ownerHeaders,
        body: { jsonrpc: '2.0', id: 1, method, params },
      })
    ).data.result;
  const { tools } = await ask('tools/list');
  assert.doesNotMatch(
    JSON.stringify(tools),
    /(service|event-types|availability|bookings|passes|invites)\.[a-z]/,
  );
  const checked = new Set();
  const run = async (name, input) => {
    const result = await ask('tools/call', { name, arguments: input });
    assert.ok(!result.isError, name + ': ' + result.content[0].text);
    fits(tools.find((t) => t.name === name).outputSchema, result.structuredContent, name);
    checked.add(name);
    return result.structuredContent;
  };
  const about = await run('service_describe', {});
  assert.ok(!('how_to_book' in about));
  assert.match((await ask('initialize', {})).instructions, /bookings_create with the offer/);
  await run('event-types_list', {});
  const list = await run('availability_list', { event_type: '30min' });
  const { invite } = await run('invites_create', {
    event_type: '30min',
    starts: [list.slots[4].start],
    guest_email: guest,
  });
  await run('availability_list', { invite });
  const { pass } = await run('passes_issue', { guest_email: guest });
  const book = (extra) =>
    run('bookings_create', {
      event_type: '30min',
      start: list.slots[0].start,
      offer: list.offer,
      guest_email: guest,
      ...extra,
    });
  const { booking } = await book();
  await run('bookings_cancel', { booking });
  const again = await run('availability_list', { event_type: '30min' });
  const booked = await book({ offer: again.offer, start: again.slots[0].start, pass });
  await run('bookings_get', { booking: booked.booking });
  await run('bookings_list', {});
  const move = await run('availability_list', { booking: booked.booking });
  await run('bookings_reschedule', {
    booking: booked.booking,
    start: move.slots[3].start,
    offer: move.offer,
  });
  assert.deepEqual([...checked].sort(), tools.map((t) => t.name).sort());
});
