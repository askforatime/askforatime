import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../src/server/http.js';
import { isPublic, publicFetch } from '../src/server/public-fetch.js';
import { FileStorage } from '../src/server/storage.js';

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'askforatime-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}
/** Starts the server as its container does, with the stand-in for Google. */
async function start(t, env) {
  const child = spawn(
    process.execPath,
    ['--import', path('./fake-google-on.js'), path('../src/server/main.js')],
    { env: { PATH: process.env.PATH, ...env } },
  );
  t.after(() => child.kill('SIGKILL'));
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (log += d));
  const exited = once(child, 'exit');
  while (!/is running[\s\S]*\n/.test(log) && child.exitCode === null)
    await new Promise((r) => setTimeout(r, 20));
  // What it printed last may still be on its way.
  await new Promise((r) => setTimeout(r, 50));
  return { child, exited, log: () => log };
}

test('a server is set up from its log, takes a booking and keeps it over a restart', async (t) => {
  const DATA_DIR = join(folder(t), 'ledger'),
    PORT = String(await freePort()),
    at = 'http://localhost:' + PORT,
    env = { DATA_DIR, PORT, PUBLIC_ORIGIN: at };
  const first = await start(t, env);
  const code = /\/setup\?code=(\S+)/.exec(first.log())?.[1];
  assert.ok(code, first.log());
  assert.equal(statSync(join(DATA_DIR, 'askforatime.sqlite')).mode & 0o77, 0);

  const jar = new Map();
  // The service answers only at its own address, so 127.0.0.1 is turned away.
  assert.equal((await fetch('http://127.0.0.1:' + PORT + '/')).status, 404);
  assert.equal((await fetch('http://127.0.0.1:' + PORT + '/healthz')).status, 200);

  const visit = (path, body) =>
    new Promise((resolve, reject) => {
      const text = body && new URLSearchParams(body).toString();
      const sent = request(
        {
          host: '127.0.0.1',
          port: PORT,
          path,
          method: body ? 'POST' : 'GET',
          headers: {
            Host: 'localhost:' + PORT,
            Cookie: [...jar].map((c) => c.join('=')).join('; '),
            ...(body && { Origin: at, 'Content-Type': 'application/x-www-form-urlencoded' }),
          },
        },
        async (answer) => {
          for (const c of answer.headers['set-cookie'] ?? [])
            jar.set(...c.split(';')[0].split(/=(.*)/s).slice(0, 2));
          let page = '';
          for await (const chunk of answer) page += chunk;
          resolve({ status: answer.statusCode, to: answer.headers.location, text: page });
        },
      );
      sent.on('error', reject);
      sent.end(text);
    });
  await visit('/setup/code', { code });
  await visit('/setup/app', { id: '1-a.apps.googleusercontent.com', secret: 'GOCSPX-secret' });
  const { to } = await visit('/setup/connect', { zone: 'UTC' });
  const state = new URL(to).searchParams.get('state');
  assert.equal(
    (await visit('/setup/auth/google?code=ok&state=' + state)).to,
    '/setup?welcome=1',
    first.log(),
  );
  const { offer, slots } = JSON.parse(
    (await visit('/api/v1/availability.list?event_type=30min&time_zone=UTC')).text,
  );
  const booked = await visit('/30min', {
    action: 'book',
    offer,
    start: String(Date.parse(slots[0].start)),
    email: 'dana@example.test',
  });
  assert.match(booked.to ?? '', /^\/manage\//, /<h1>.*?<\/h1>/.exec(booked.text)?.[0]);

  // One ledger, one server: a second copy would book the same times.
  const second = await start(t, { ...env, PORT: String(await freePort()) });
  assert.equal((await second.exited)[0], 1);
  assert.match(second.log(), /Another copy is already running/);

  first.child.kill('SIGTERM');
  assert.equal((await first.exited)[0], 0);
  const again = await start(t, env);
  assert.doesNotMatch(again.log(), /setup\?code/);
  assert.match((await visit(booked.to)).text, /meet\.google\.com/);
});

test('a server needs its own https address', async (t) => {
  for (const PUBLIC_ORIGIN of ['', 'book.example.com', 'http://book.example.com']) {
    const { exited, log } = await start(t, { PUBLIC_ORIGIN, DATA_DIR: folder(t) });
    assert.equal((await exited)[0], 1);
    assert.match(log(), /Set PUBLIC_ORIGIN/);
  }
});

test('the guest’s address comes from the proxy, and never from the guest', async (t) => {
  const seen = [];
  const server = serve((request) => {
    seen.push([request.url, request.headers.get('CF-Connecting-IP')]);
    return new Response('ok');
  }, 'https://book.example.test').listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const visit = (headers) =>
    fetch('http://127.0.0.1:' + server.address().port + '/a?b=1', { headers });
  await visit({ 'CF-Connecting-IP': '6.6.6.6' });
  await visit({ 'CF-Connecting-IP': '6.6.6.6', 'X-Forwarded-For': '6.6.6.6, 8.8.4.4' });
  assert.deepEqual(
    seen.map(([, address]) => address),
    ['127.0.0.1', '8.8.4.4'],
  );
  assert.match(seen[0][0], /^https:\/\/127\.0\.0\.1:\d+\/a\?b=1$/);
});

test('an alarm rings at its time, and again later when its work fails', async () => {
  const storage = new FileStorage(':memory:');
  let rings = 0;
  await storage.onAlarm(async () => {
    rings++;
  });
  assert.equal(rings, 1, 'what came due while stopped is done at the start');
  await storage.setAlarm(Date.now() + 20);
  assert.ok(await storage.getAlarm());
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(rings, 2);
  assert.equal(await storage.getAlarm(), null);
  await storage.onAlarm(async () => {
    throw Error('down');
  });
  assert.ok((await storage.getAlarm()) > Date.now() + 30000);
  storage.close();
});

test('an address a stranger chose is read only from the public internet', async () => {
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.100.1.1',
    '0.0.0.0',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:10.0.0.1',
    'not an address',
  ])
    assert.equal(isPublic(address), false, address);
  for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111'])
    assert.equal(isPublic(address), true, address);
  for (const url of [
    'http://example.com/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://localhost/',
  ])
    await assert.rejects(publicFetch(url), /Not a public address/, url);
});
