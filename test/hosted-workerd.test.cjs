// The hosted Worker in workerd, with Google and Stripe stood in for: sign up, start the plan
// through a signed webhook, then open the new link. Runs where Miniflare is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
let runtime;
try {
  runtime = require(process.env.MINIFLARE_MODULE || 'miniflare');
} catch (error) {
  if (process.env.MINIFLARE_MODULE || error.code !== 'MODULE_NOT_FOUND') throw error;
}

const src = join(__dirname, '..', 'src');
const APP = 'https://my.askforatime.test';

/** An iCloud account with one calendar and one subscription, and the link it subscribes to. */
function calendarServer(url, req) {
  const xml = (body) =>
    new Response(
      '<?xml version="1.0" encoding="UTF-8"?><multistatus xmlns="DAV:">' + body + '</multistatus>',
      { status: 207, headers: { 'Content-Type': 'text/xml' } },
    );
  const answer = (href, props) =>
    '<response><href>' +
    href +
    '</href><propstat><prop>' +
    props +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>';
  if (url.hostname === 'team.example.test')
    return new Response('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n');
  if (url.hostname === 'login.microsoftonline.com')
    return Response.json({
      access_token: 'ms',
      refresh_token: 'ms-refresh',
      id_token: 'x.' + btoa(JSON.stringify({ tid: '9188040d-6c67-4c5b-b112-36a304b66dad' })) + '.x',
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'User.Read Calendars.ReadBasic',
    });
  if (url.pathname === '/v1.0/me') return Response.json({ id: 'ms-1', mail: 'sam@office.test' });
  if (url.pathname === '/v1.0/me/calendars')
    return Response.json({ value: [{ id: 'cal-A', name: 'Calendar' }] });
  if (url.hostname === 'graph.microsoft.com') return Response.json({ value: [] });
  if (!url.hostname.endsWith('icloud.com')) return null;
  if (req.headers.get('Authorization') !== 'Basic ' + btoa('sam@icloud.test:abcd-efgh-ijkl-mnop'))
    return new Response('', { status: 401 });
  if (url.pathname === '/')
    return xml(
      answer('/', '<current-user-principal><href>/1/principal/</href></current-user-principal>'),
    );
  if (url.pathname === '/1/principal/')
    return xml(
      answer(
        '/1/principal/',
        '<calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">https://p1-caldav.icloud.com:443/1/calendars/</href></calendar-home-set>',
      ),
    );
  if (req.method === 'PROPFIND')
    return xml(
      answer('/1/calendars/', '<resourcetype><collection/></resourcetype>') +
        answer(
          '/1/calendars/home/',
          '<displayname>Home</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>',
        ) +
        answer(
          '/1/calendars/team/',
          '<displayname>Team</displayname><resourcetype><collection/><subscribed xmlns="http://calendarserver.org/ns/"/></resourcetype><source xmlns="http://calendarserver.org/ns/"><href xmlns="DAV:">webcal://team.example.test/a.ics</href></source>',
        ),
    );
  return xml('');
}

test(
  'a hosted owner signs up, starts a plan and their link opens',
  { skip: !runtime },
  async () => {
    const entry = 'hosted/worker.js';
    const files = readdirSync(src, { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .sort((a, b) => (a === entry ? -1 : b === entry ? 1 : 0));
    const google = [];
    const options = {
      compatibilityDate: '2026-09-01',
      cf: false,
      modulesRoot: src,
      modules: files.map((f) => ({
        type: 'ESModule',
        path: join(src, f),
        contents: readFileSync(join(src, f), 'utf8'),
      })),
      durableObjects: {
        OWNERS: { className: 'OwnerCalendar', useSQLite: true },
        DIRECTORY: { className: 'OwnerDirectory', useSQLite: true },
      },
      bindings: {
        APP_HOST: 'my.askforatime.test',
        HOSTED_DOMAIN: 'askforatime.test',
        HOSTED_KEY: btoa('h'.repeat(32)),
        GOOGLE_CLIENT_ID: 'client',
        GOOGLE_CLIENT_SECRET: 'secret',
        MICROSOFT_CLIENT_ID: 'ms-client',
        MICROSOFT_CLIENT_SECRET: 'ms-secret',
        STRIPE_WEBHOOK_SECRET: 'whsec_test',
        RESEND_API_KEY: 're_test',
        MAIL_FROM: 'tim@askforatime.test',
      },
      outboundService: async (req) => {
        const url = new URL(req.url);
        google.push(url.hostname + url.pathname);
        if (url.hostname === 'oauth2.googleapis.com') {
          const body = new URLSearchParams(await req.text());
          if (body.get('grant_type') === 'authorization_code')
            return Response.json({
              access_token: 'a',
              refresh_token: 'r',
              expires_in: 3600,
              token_type: 'Bearer',
              scope:
                'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events.freebusy https://www.googleapis.com/auth/calendar.events.owned',
            });
          return Response.json({ access_token: 'a', expires_in: 3600, token_type: 'Bearer' });
        }
        if (url.hostname === 'openidconnect.googleapis.com')
          return Response.json({
            sub: 'g-1',
            email: 'sam@example.test',
            email_verified: true,
            name: 'Sam Example',
          });
        if (url.pathname.endsWith('/freeBusy')) {
          const { timeMin, timeMax } = await req.json();
          return Response.json({
            timeMin,
            timeMax,
            calendars: { 'sam@example.test': { busy: [] } },
          });
        }
        const calendar = calendarServer(url, req);
        return calendar ?? new Response('{}', { status: 404 });
      },
    };
    const { Miniflare, convertV4MiniflareOptions } = runtime;
    const mf = new Miniflare(
      convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options,
    );
    try {
      const start = await mf.dispatchFetch(APP + '/start', {
        method: 'POST',
        redirect: 'manual',
        headers: { Origin: APP, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'name=sam',
      });
      assert.equal(start.status, 303);
      await start.text();
      const oauth = start.headers.get('set-cookie').split(';')[0];
      const state = new URL(start.headers.get('location')).searchParams.get('state');
      const back = await mf.dispatchFetch(APP + '/auth/google?code=c&state=' + state, {
        redirect: 'manual',
        headers: { Cookie: oauth },
      });
      assert.equal(back.status, 303);
      await back.text();
      const session = back.headers
        .getSetCookie()
        .find((c) => c.startsWith('__Host-aft='))
        .split(';')[0];
      const home = await mf.dispatchFetch(APP + '/', { headers: { Cookie: session } });
      assert.match(await home.text(), /sam\.askforatime\.test/);

      const www = await mf.dispatchFetch('https://www.askforatime.test/terms/?a=1', {
        redirect: 'manual',
      });
      assert.equal(www.status, 301);
      assert.equal(www.headers.get('location'), 'https://askforatime.test/terms/?a=1');
      await www.text();

      // Mail already sent keeps its pictures while a link is closed.
      const art = await mf.dispatchFetch('https://sam.askforatime.test/mail/confirmed.gif');
      assert.equal(art.headers.get('Content-Type'), 'image/gif');
      await art.arrayBuffer();
      const closed = await mf.dispatchFetch('https://sam.askforatime.test/30min');
      assert.equal(closed.status, 404);
      await closed.text();

      const id = await (
        await mf.getDurableObjectNamespace('DIRECTORY')
      )
        .get((await mf.getDurableObjectNamespace('DIRECTORY')).idFromName('directory'))
        .ownerOfName('sam');
      const payload = JSON.stringify({
        type: 'customer.subscription.created',
        data: {
          object: { id: 'sub_1', customer: 'cus_1', status: 'trialing', metadata: { owner: id } },
        },
      });
      const t = Math.floor(Date.now() / 1000);
      const v1 = createHmac('sha256', 'whsec_test')
        .update(t + '.' + payload)
        .digest('hex');
      const hook = await mf.dispatchFetch(APP + '/stripe/webhook', {
        method: 'POST',
        headers: { 'Stripe-Signature': 't=' + t + ',v1=' + v1 },
        body: payload,
      });
      assert.equal(hook.status, 200);
      await hook.text();

      const open = await mf.dispatchFetch('https://sam.askforatime.test/30min');
      const page = await open.text();
      assert.equal(open.status, 200, page);
      assert.match(page, /Sam Example/);
      assert.ok(!google.some((h) => h.startsWith('gmail.')), 'nothing asks Gmail');

      // An assistant reaches the same link through the one shared address, across two objects.
      const ask = async (name, args) => {
        const response = await mf.dispatchFetch('https://mcp.askforatime.test/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        });
        return (await response.json()).result;
      };
      const times = await ask('availability_list', {
        calendar: 'sam.askforatime.test',
        event_type: '30min',
        week: 1,
      });
      assert.ok(times.structuredContent.slots.length > 0, JSON.stringify(times));
      const held = await ask('bookings_create', {
        calendar: 'sam',
        event_type: '30min',
        start: times.structuredContent.slots[0].start,
        offer: times.structuredContent.offer,
        guest_email: 'dana@example.test',
      });
      assert.equal(held.structuredContent?.status, 'awaiting_confirmation', JSON.stringify(held));
      const refused = await ask('bookings_create', {
        calendar: 'sam',
        event_type: '30min',
        start: times.structuredContent.slots[1].start,
        offer: 'not an offer',
        guest_email: 'dana@example.test',
      });
      assert.equal(refused.isError, true);
      assert.doesNotMatch(refused.content[0].text, /temporarily unavailable/);

      // Every calendar action crosses from the account page to the owner's object by RPC.
      const post = async (path, body) => {
        const response = await mf.dispatchFetch(APP + '/calendars/' + path, {
          method: 'POST',
          redirect: 'manual',
          headers: {
            Cookie: session,
            Origin: APP,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(body).toString(),
        });
        const text = await response.text();
        assert.equal(response.status, 303, path + ': ' + text);
        assert.match(response.headers.get('location'), /^\/calendars(\?open=[0-9a-f]{12})?$/);
      };
      const account = async () =>
        (await mf.dispatchFetch(APP + '/calendars', { headers: { Cookie: session } })).text();
      await post('apple', { account: 'sam@icloud.test', password: 'abcd-efgh-ijkl-mnop' });
      await post('feed', { link: 'webcal://team.example.test/b.ics', name: 'Fixtures' });
      const consent = await mf.dispatchFetch(APP + '/calendars/microsoft', {
        method: 'POST',
        redirect: 'manual',
        headers: { Cookie: session, Origin: APP },
      });
      await consent.text();
      const asked = new URL(consent.headers.get('location'));
      const returned = await mf.dispatchFetch(
        APP + '/auth/microsoft?code=c&state=' + asked.searchParams.get('state'),
        {
          redirect: 'manual',
          headers: { Cookie: session + '; ' + consent.headers.get('set-cookie').split(';')[0] },
        },
      );
      assert.equal(returned.status, 303, await returned.text());
      const connected = await account();
      assert.match(connected, /sam@office\.test/);
      assert.match(connected, /sam@icloud\.test/);
      assert.match(connected, /value="\/1\/calendars\/team\/" checked/);
      const connection = connected.match(/sam@icloud\.test.*?name="id" value="([0-9a-f]{12})"/)[1];
      await post('choose', { id: connection, on: '/1/calendars/home/' });
      assert.doesNotMatch(await account(), /value="\/1\/calendars\/team\/" checked/);
      const all = await mf.dispatchFetch('https://sam.askforatime.test/30min');
      assert.equal(all.status, 200, await all.text());
      await post('remove', { id: connection });
      assert.doesNotMatch(await account(), /sam@icloud\.test/);
    } finally {
      await mf.dispose();
    }
  },
);
