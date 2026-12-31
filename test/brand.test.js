import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './support.js';
import { Branding } from '../src/core/branding.js';
import { Pages } from '../src/surfaces/pages.js';

test('the pages are drawn in the Ask for a time brand, with Tim in the mood of each state', async () => {
  const f = fixture();
  const picker = await f.call('/30min');
  assert.match(picker.data, /class="tim t-found"/);
  assert.match(picker.data, /I found some times with/);
  assert.match(picker.data, /name="start" value="\d+"/);
  assert.match(picker.data, /prefers-reduced-motion/);
  assert.match(picker.headers.get('Content-Security-Policy'), /font-src 'self'/);
  assert.doesNotMatch(picker.data, /fonts\.googleapis|fonts\.gstatic/);
  const missing = await f.call('/nope');
  assert.equal(missing.status, 404);
  assert.match(missing.data, /class="tim t-gone"/);
});

test('a guest can get a link of their own only where the service offers one', async () => {
  const join = 'https://askforatime.test/',
    page = async (settings) =>
      new Pages(new Branding({ OWNER_NAME: 'Sam', ...settings }), settings.THEME)
        .page('Hi', '')
        .text();
  assert.match(
    await page({ JOIN_URL: join }),
    /<a class="join" href="https:\/\/askforatime\.test\/" rel="noreferrer">.*Get your own link/,
  );
  for (const settings of [{}, { JOIN_URL: join, THEME: 'plain' }])
    assert.doesNotMatch(await page(settings), /Get your own link/);
});

test('the brand fonts are served from the Worker, byte for byte', async () => {
  const f = fixture();
  for (const name of ['baloo-2', 'nunito']) {
    const response = await f.app.fetch(
      new Request('https://book.example.test/fonts/' + name + '.woff2'),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'font/woff2');
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual(
      bytes,
      new Uint8Array(readFileSync(new URL('../assets/fonts/' + name + '.woff2', import.meta.url))),
    );
  }
  assert.equal((await f.call('/fonts/comic-sans.woff2')).status, 404);
});

test('THEME=plain keeps the original unbranded pages', async () => {
  const f = fixture({ env: { THEME: 'plain' } });
  const page = (await f.call('/30min')).data;
  assert.doesNotMatch(page, /class="tim|ask for a time|I found some times/);
  assert.match(page, /Georgia,serif/);
  assert.match(page, /<h1>Book a meeting · 30 minutes<\/h1>/);
});
