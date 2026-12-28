import test from 'node:test';
import assert from 'node:assert/strict';
import { Availability } from '../src/core/providers/availability.js';
import { feedAddress } from '../src/core/providers/feed.js';
import { parseXml } from '../src/core/xml.js';

const from = Date.parse('2027-01-04T00:00:00Z'),
  to = Date.parse('2027-01-11T00:00:00Z');
const hour = (day, h) => {
  const start = Date.parse(`2027-01-${day}T${h}:00:00Z`);
  return [start, start + 3600000];
};
const ics = (day, h) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${day}${h}\r\nDTSTART:202701${day}T${h}0000Z\r\nDURATION:PT1H\r\nSUMMARY:Private &amp; &lt;secret&gt;\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const xml = (body) =>
  new Response(
    `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${body}</multistatus>`,
    { status: 207 },
  );
const answer = (href, props) =>
  `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
const collection = (id, name, kind, more = '') =>
  answer(
    `/123/calendars/${id}/`,
    `<resourcetype><collection/>${kind}</resourcetype><displayname>${name}</displayname>${more}`,
  );
const events = '<C:calendar/>';
const holds = (kind) =>
  `<C:supported-calendar-component-set><C:comp name="${kind}"/></C:supported-calendar-component-set>`;
const subscription = (url) =>
  `<source xmlns="http://calendarserver.org/ns/"><href xmlns="DAV:">${url}</href></source>`;

/** iCloud and the public web, as far as these calendars need them. */
function world(t, overrides = {}) {
  const seen = [];
  const answers = {
    'https://caldav.icloud.com/': () =>
      xml(
        answer(
          '/',
          '<current-user-principal><href>/123/principal/</href></current-user-principal>',
        ),
      ),
    'https://caldav.icloud.com/123/principal/': () =>
      xml(
        answer(
          '/123/principal/',
          '<C:calendar-home-set><href>https://p42-caldav.icloud.com:443/123/calendars/</href></C:calendar-home-set>',
        ),
      ),
    'https://p42-caldav.icloud.com/123/calendars/': () =>
      xml(
        collection('', '', '') +
          collection('home', 'Home', events, holds('VEVENT')) +
          collection('work', 'Work', events, holds('VEVENT')) +
          collection('todo', 'Reminders', events, holds('VTODO')) +
          collection(
            'team',
            'Team',
            '<subscribed xmlns="http://calendarserver.org/ns/"/>',
            subscription('webcal://team.example.test/fixtures.ics'),
          ),
      ),
    'https://p42-caldav.icloud.com/123/calendars/home/': () =>
      xml(answer('/1.ics', `<C:calendar-data>${ics('04', '15')}</C:calendar-data>`)),
    'https://p42-caldav.icloud.com/123/calendars/work/': () =>
      xml(answer('/2.ics', `<C:calendar-data><![CDATA[${ics('05', '15')}]]></C:calendar-data>`)),
    'https://team.example.test/fixtures.ics': () => new Response(ics('06', '15')),
    'https://feeds.example.test/a.ics': () =>
      new Response(null, { status: 302, headers: { Location: '/b.ics' } }),
    'https://feeds.example.test/b.ics': () => new Response(ics('07', '15')),
    ...overrides,
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    seen.push({ url, ...options });
    assert.equal(options.redirect, 'manual');
    const reply = answers[url];
    assert.ok(reply, 'unexpected request to ' + url);
    return reply();
  });
  return seen;
}
const availability = (owner) =>
  new Availability({ google: [], outlook: [], ...owner }, {}, 'America/Chicago');
const apple = [{ account: 'sam@icloud.test', password: 'abcd-efgh' }];
const sorted = (list) => list.sort((a, b) => a[0] - b[0]);

test('an Apple account is busy in every calendar it holds or subscribes to, and in a linked one', async (t) => {
  const seen = world(t);
  const all = availability({ apple, feeds: [{ url: 'webcal://feeds.example.test/a.ics' }] });
  assert.deepEqual(sorted(await all.busy(from, to)), [
    hour('04', 15),
    hour('05', 15),
    hour('06', 15),
    hour('07', 15),
  ]);
  for (const { url, headers } of seen)
    assert.equal(
      !!headers.Authorization,
      new URL(url).hostname.endsWith('.icloud.com'),
      'the Apple password goes to Apple and nowhere else: ' + url,
    );
  assert.match(seen.find((r) => r.method === 'REPORT').body, /start="20270104T000000Z"/);
});

test('a calendar the owner leaves out does not block a time, and is not read', async (t) => {
  const seen = world(t);
  const some = availability({ apple: [{ ...apple[0], skip: ['/123/calendars/work/', 'Team'] }] });
  assert.deepEqual(await some.busy(from, to), [hour('04', 15)]);
  assert.ok(!seen.some((r) => /work|team/.test(r.url)));
});

test('a subscribed calendar is not fetched again for every week a guest looks at', async (t) => {
  const seen = world(t);
  const feeds = availability({ feeds: [{ url: 'https://feeds.example.test/b.ics' }] });
  await feeds.busy(from, to);
  await feeds.busy(from, to);
  assert.equal(seen.length, 1);
});

test('one calendar that cannot be read closes availability, and the error names no address', async (t) => {
  const home = 'https://p42-caldav.icloud.com/123/calendars/';
  const team = 'https://team.example.test/fixtures.ics';
  for (const [url, reply, diagnostic] of [
    [
      'https://caldav.icloud.com/',
      () => new Response('no', { status: 401 }),
      'apple-availability/401/rejected',
    ],
    [
      home,
      () =>
        new Response(null, { status: 301, headers: { Location: 'https://evil.example.test/' } }),
      'apple-validation/0/calendar-address',
    ],
    [
      home,
      () =>
        xml(collection('odd', 'Odd', events))
          .text()
          .then((x) => new Response(x.slice(0, -20))),
      'apple-validation/0/incomplete-calendar-list',
    ],
    [
      home,
      () => xml('<response><href>/x/</href><status>HTTP/1.1 500 Oops</status></response>'),
      'apple-validation/0/incomplete-calendar-list',
    ],
    [
      home + 'work/',
      () => xml(answer('/2.ics', '<getetag>1</getetag>')),
      'apple-validation/0/incomplete-calendar-response',
    ],
    [team, () => new Response('gone', { status: 410 }), 'feed-availability/410/rejected'],
    [team, () => new Response('<html>'), 'apple-validation/0/incomplete-calendar-text'],
  ]) {
    world(t, { [url]: reply });
    await assert.rejects(availability({ apple }).busy(from, to), (error) => {
      assert.equal(error.diagnostic, diagnostic);
      assert.doesNotMatch(error.message + error.diagnostic, /example\.test|sam|abcd/);
      return true;
    });
    t.mock.restoreAll();
  }
});

test('an Apple server may not send the password to another host', async (t) => {
  const seen = world(t, {
    'https://caldav.icloud.com/123/principal/': () =>
      xml(
        answer(
          '/',
          '<C:calendar-home-set><href>https://icloud.com.evil.example.test/</href></C:calendar-home-set>',
        ),
      ),
  });
  await assert.rejects(availability({ apple }).busy(from, to), /Provider unavailable/);
  assert.ok(seen.every((r) => new URL(r.url).hostname.endsWith('.icloud.com')));
});

test('a calendar link must be a public web address', () => {
  assert.equal(feedAddress('webcal://a.example/x.ics?k=1').href, 'https://a.example/x.ics?k=1');
  assert.equal(feedAddress('http://a.example/x.ics').protocol, 'https:');
  for (const bad of [
    '',
    'calendar',
    'file:///etc/passwd',
    'ftp://a.example/x',
    'https://localhost/x',
    'https://127.0.0.1/x',
    'https://2130706433/x',
    'https://[::1]/x',
    'https://printer.local/x',
    'https://sam:secret@a.example/x',
    'https://a.example:8443/x',
  ])
    assert.throws(() => feedAddress(bad), /Invalid calendar address/, bad);
});

test('the XML reader follows namespaces and refuses a cut-off or trick document', () => {
  const root = parseXml('<a:r xmlns:a="DAV:"><b xmlns="x" k=\'1\'>A &#38; B</b><!-- c --></a:r>');
  assert.equal(root.namespace, 'DAV:');
  assert.deepEqual(
    [root.children[0].namespace, root.children[0].attributes.k, root.children[0].text],
    ['x', '1', 'A & B'],
  );
  for (const bad of ['', '<a>', '<a></b>', '<a/><b/>', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'])
    assert.throws(() => parseXml(bad), Error, bad);
});
