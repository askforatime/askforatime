// The Worker anyone deploys, in workerd with a real Durable Object and a stand-in for Google: set
// up in the browser, then open. Runs where Miniflare is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
let runtime;
try {
  runtime = require(process.env.MINIFLARE_MODULE || 'miniflare');
} catch (error) {
  if (process.env.MINIFLARE_MODULE || error.code !== 'MODULE_NOT_FOUND') throw error;
}

const src = join(__dirname, '..', 'src');
const LINK = 'https://askforatime.sam.workers.test';

test('a deployed Worker is set up at /setup and its link opens', { skip: !runtime }, async () => {
  const entry = 'worker.js';
  const files = readdirSync(src, { recursive: true })
    .filter((f) => f.endsWith('.js') && !f.startsWith('server') && f !== 'hosted/worker.js')
    .sort((a, b) => (a === entry ? -1 : b === entry ? 1 : 0));
  const options = {
    compatibilityDate: '2026-09-01',
    cf: false,
    modulesRoot: src,
    modules: files.map((f) => ({
      type: 'ESModule',
      path: join(src, f),
      contents: readFileSync(join(src, f), 'utf8'),
    })),
    durableObjects: { BOOKINGS: { className: 'BookingCalendar', useSQLite: true } },
    bindings: { SETUP_CODE: 'a long setup code' },
    outboundService: async (req) => {
      const google = globalThis.fetch;
      return google(req.url, {
        method: req.method,
        headers: Object.fromEntries(req.headers),
        body: req.method === 'GET' ? undefined : await req.text(),
      });
    },
  };
  const { fakeGoogle } = await import('./fake-google.js');
  const { Miniflare, convertV4MiniflareOptions } = runtime;
  const mf = new Miniflare(
    convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options,
  );
  await mf.ready;
  const google = fakeGoogle();
  const jar = new Map();
  const visit = async (path, body) => {
    const response = await mf.dispatchFetch(LINK + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        Cookie: [...jar].map((c) => c.join('=')).join('; '),
        ...(body && { Origin: LINK, 'Content-Type': 'application/x-www-form-urlencoded' }),
      },
      body: body && new URLSearchParams(body).toString(),
    });
    for (const c of response.headers.getSetCookie())
      jar.set(...c.split(';')[0].split(/=(.*)/s).slice(0, 2));
    return {
      status: response.status,
      to: response.headers.get('Location'),
      text: await response.text(),
    };
  };
  try {
    assert.match((await visit('/')).text, /Not set up yet/);
    await visit('/setup/code', { code: 'a long setup code' });
    await visit('/setup/app', { id: '1-a.apps.googleusercontent.com', secret: 'GOCSPX-secret' });
    const { to } = await visit('/setup/connect', { zone: 'Europe/Madrid' });
    const state = new URL(to).searchParams.get('state');
    assert.equal((await visit('/setup/auth/google?code=ok&state=' + state)).to, '/setup?welcome=1');
    assert.match((await visit('/setup')).text, /Hi, Sam Lee!/);
    assert.equal((await visit('/30min')).status, 200);
  } finally {
    google.restore();
    await mf.dispose();
  }
});
