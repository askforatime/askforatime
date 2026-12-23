import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, guest, origin, policy } from './support.js';

/** The preview tags of a page, by name, as a chat app reads them. */
function tags(html) {
  const decode = (text) =>
    text
      .replaceAll('&#39;', "'")
      .replaceAll('&quot;', '"')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  return Object.fromEntries(
    [...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)">/g)].map(
      ([, name, content]) => [name, decode(content)],
    ),
  );
}
async function invited(f, count) {
  const list = (await f.api('availability.list', { event_type: '30min', week: 1 })).data;
  const starts = list.slots.slice(0, count).map((slot) => slot.start);
  const made = await f.api(
    'invites.create',
    { event_type: '30min', starts, guest_email: guest },
    f.ownerHeaders,
  );
  return '/i/' + made.data.invite;
}
const ivan = { OWNER_NAME: 'Ivan Novak' };

test('an invite for one time names it in the preview, with its zone and length', async () => {
  const f = fixture({ env: ivan });
  const path = await invited(f, 1),
    html = (await f.call(path)).data,
    preview = tags(html);
  assert.equal(preview['og:title'], 'Mon Dec 21 at 9:00 AM Central · 30 min with Ivan');
  assert.equal(preview['og:description'], 'Tap to book it. Tim sorts out the rest.');
  assert.equal(preview['og:url'], origin + path);
  assert.equal(preview['og:type'], 'website');
  assert.equal(preview['og:site_name'], 'Ask for a time');
  assert.ok(!Object.values(preview).some((value) => value.includes(guest)));
});

test('the preview names a zone that has no short name in full', async () => {
  const f = fixture({ env: ivan });
  const path = await invited(f, 1);
  const title = async (zone) =>
    tags((await f.call(path + '?zone=' + encodeURIComponent(zone))).data)['og:title'];
  assert.equal(
    await title('Asia/Kolkata'),
    'Mon Dec 21 at 8:30 PM India Standard Time · 30 min with Ivan',
  );
  assert.equal(await title('UTC'), 'Mon Dec 21 at 3:00 PM UTC · 30 min with Ivan');
});

test('an invite for several times counts the ones still open', async () => {
  const f = fixture({ env: ivan });
  const preview = tags((await f.call(await invited(f, 3))).data);
  assert.equal(preview['og:title'], '3 times with Ivan · 30 min');
  assert.equal(preview['og:description'], 'Pick a time and Tim sorts out the rest.');
});

test('the booking links invite a guest to book, and other pages keep their own title', async () => {
  const f = fixture({ env: ivan });
  for (const path of ['/', '/30min']) {
    const preview = tags((await f.call(path)).data);
    assert.equal(preview['og:title'], 'Book a time with Ivan', path);
    assert.equal(preview['og:url'], origin + path);
  }
  const missing = tags((await f.call('/nope')).data);
  assert.equal(missing['og:title'], 'Page unavailable · Ivan Novak');
  assert.equal(missing['og:url'], undefined);
  const unnamed = tags((await fixture().call('/')).data);
  assert.equal(unnamed['og:title'], 'Book a time with the organizer');
});

test('a name with markup in it stays text in the preview', async () => {
  const f = fixture({ env: { OWNER_NAME: '"><script>alert(1)</script>' } });
  const html = (await f.call('/')).data;
  assert.doesNotMatch(html, /<script>alert/);
  assert.equal(tags(html)['og:title'], 'Book a time with "><script>alert(1)</script>');
});

test('the preview shows Tim from this Worker, without spending the address limit', async () => {
  const f = fixture();
  const html = (await f.call('/')).data,
    preview = tags(html);
  assert.equal(preview['og:image'], origin + '/previews/card.png');
  assert.equal(preview['og:image:width'], '1200');
  assert.equal(preview['og:image:height'], '630');
  assert.equal(preview['og:image:alt'], 'Tim, the Ask for a time clock');
  assert.equal(preview['twitter:card'], 'summary_large_image');
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon.png">/);
  const get = (path) => f.app.fetch(new Request(origin + path));
  for (const [path, file, width, height] of [
    ['/previews/card.png', 'card.png', 1200, 630],
    ['/apple-touch-icon.png', 'icon.png', 180, 180],
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/png');
    assert.match(response.headers.get('Cache-Control'), /public, max-age=\d{6}/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(
      bytes,
      readFileSync(new URL('../assets/previews/' + file, import.meta.url)),
      'run node scripts/previews/build.mjs',
    );
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [width, height]);
  }
  for (let i = 0; i < 200; i++) assert.equal((await get('/previews/card.png')).status, 200);
});

test('THEME=plain gets the words of a preview and nothing of the brand', async () => {
  const f = fixture({ env: { ...ivan, THEME: 'plain' }, policies: { 30: policy } });
  const html = (await f.call('/')).data,
    preview = tags(html);
  assert.equal(preview['og:title'], 'Book a time with Ivan');
  assert.deepEqual(Object.keys(preview).sort(), [
    'og:description',
    'og:title',
    'og:type',
    'og:url',
  ]);
  assert.doesNotMatch(html, /Tim |Ask for a time|apple-touch-icon/);
  const single = tags((await f.call(await invited(f, 1))).data);
  assert.equal(single['og:description'], 'Tap to book it.');
  for (const path of ['/previews/card.png', '/apple-touch-icon.png'])
    assert.equal((await f.call(path)).status, 404);
});
