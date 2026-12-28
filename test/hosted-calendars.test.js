import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from './support.js';
import { Console } from '../src/hosted/console.js';
import { AppCodes } from '../src/hosted/devices.js';
import { Directory } from '../src/hosted/directory.js';
import { HostedOwner } from '../src/hosted/owner.js';
import { Sessions } from '../src/hosted/session.js';
import { MicrosoftConsent } from '../src/hosted/microsoft.js';
import { GOOGLE_BUSY_SCOPES, GOOGLE_SCOPES } from '../src/hosted/google.js';

const KEY = btoa('h'.repeat(32));
const APP = 'https://my.askforatime.test';
const env = {
  HOSTED_KEY: KEY,
  HOSTED_DOMAIN: 'askforatime.test',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  MICROSOFT_CLIENT_ID: 'ms-client',
  MICROSOFT_CLIENT_SECRET: 'ms-secret',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'tim@askforatime.test',
  SUPPORT_EMAIL: 'hello@askforatime.test',
  APP_HOST: 'my.askforatime.test',
};
const sam = { subject: 'sub-sam', email: 'sam@example.test', refresh: 'refresh-sam' };
const work = { subject: 'sub-work', email: 'sam@work.test', refresh: 'refresh-work' };
const PASSWORD = 'abcd-efgh-ijkl-mnop';
const people = [sam, work];
const TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** Google, iCloud and one calendar link. `down` holds the hosts that fail. */
function world(t) {
  const down = new Set(),
    revoked = [],
    mail = [],
    seen = [];
  let rotations = 0;
  const xml = (body) =>
    new Response(
      `<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${body}</multistatus>`,
      { status: 207 },
    );
  const answer = (href, props) =>
    `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
  const calendar = (id, name) =>
    answer(
      `/1/${id}/`,
      `<resourcetype><C:calendar/></resourcetype><displayname>${name}</displayname>`,
    );
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address);
    seen.push(address);
    if (down.has(url.hostname)) return new Response('{}', { status: 500 });
    if (url.hostname === 'api.resend.com') {
      mail.push({ key: options.headers['Idempotency-Key'], ...JSON.parse(options.body) });
      return Response.json({ id: 'mail-' + mail.length });
    }
    if (url.pathname === '/revoke') {
      revoked.push(new URLSearchParams(options.body).get('token'));
      return Response.json({});
    }
    if (url.hostname === 'login.microsoftonline.com') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('client_secret'), 'ms-secret');
      assert.equal(
        url.pathname.split('/')[1],
        form.get('grant_type') === 'refresh_token' ? TENANT : 'common',
      );
      return Response.json({
        access_token: 'ms-access',
        refresh_token: 'ms-refresh-' + ++rotations,
        id_token: 'x.' + btoa(JSON.stringify({ tid: TENANT })) + '.x',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'https://graph.microsoft.com/User.Read Calendars.ReadBasic',
      });
    }
    if (url.pathname === '/v1.0/me')
      return Response.json({ id: 'ms-1', mail: null, userPrincipalName: 'Sam@Office.test' });
    if (url.pathname === '/v1.0/me/calendars')
      return Response.json({
        value: [
          { id: 'cal-A', name: 'Calendar' },
          { id: 'cal-B', name: 'Holidays' },
        ],
      });
    if (url.pathname.endsWith('/calendarView')) return Response.json({ value: [] });
    if (url.hostname === 'oauth2.googleapis.com')
      return Response.json({
        access_token: new URLSearchParams(options.body).get('refresh_token'),
        token_type: 'Bearer',
        expires_in: 3600,
      });
    const bearer = options.headers.Authorization?.replace('Bearer ', '');
    if (url.hostname === 'openidconnect.googleapis.com') {
      const who = people.find((p) => p.refresh === bearer);
      return Response.json({ sub: who.subject, email: who.email, email_verified: true });
    }
    if (url.pathname.endsWith('/freeBusy')) {
      const { timeMin, timeMax, items } = JSON.parse(options.body);
      const read = ({ id }) =>
        id.startsWith('missing') ? { errors: [{ reason: 'notFound' }] } : { busy: [] };
      return Response.json({
        timeMin,
        timeMax,
        calendars: Object.fromEntries(items.map((i) => [i.id, read(i)])),
      });
    }
    if (url.hostname === 'caldav.icloud.com') {
      if (options.headers.Authorization !== 'Basic ' + btoa('sam@icloud.test:' + PASSWORD))
        return new Response('', { status: 401 });
      if (url.pathname === '/')
        return xml(
          answer('/', '<current-user-principal><href>/me/</href></current-user-principal>'),
        );
      if (url.pathname === '/me/')
        return xml(answer('/', '<C:calendar-home-set><href>/1/</href></C:calendar-home-set>'));
      if (url.pathname === '/1/') return xml(calendar('home', 'Home') + calendar('kids', 'Kids'));
      return xml('');
    }
    if (url.hostname === 'team.example.test')
      return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    throw Error('Unexpected request');
  });
  return { down, revoked, seen, mail };
}

async function account(options) {
  const directory = new Directory(store().sql),
    owners = new Map();
  const owner = (id) => {
    if (!owners.has(id)) {
      const s = store();
      s.deleteAll = async () => {
        for (const { name } of s.sql
          .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
          .toArray())
          s.sql.exec('DROP TABLE "' + name + '"');
      };
      owners.set(id, new HostedOwner(s, env, options));
    }
    return owners.get(id);
  };
  const asked = [];
  let next = sam;
  const google = {
    async start({ scopes = GOOGLE_SCOPES } = {}) {
      asked.push(scopes);
      return { url: 'https://accounts.google.com/x', state: 'st', verifier: 've' };
    },
    finish: async () => next,
  };
  const sessions = new Sessions(KEY);
  const app = new Console({
    origin: APP,
    linkDomain: env.HOSTED_DOMAIN,
    directory,
    owner,
    google,
    microsoft: new MicrosoftConsent({
      clientId: 'ms-client',
      clientSecret: 'ms-secret',
      redirect: APP + '/auth/microsoft',
    }),
    billing: { periods: ['year'] },
    sessions,
    codes: new AppCodes(KEY),
  });
  const id = 'owner-1';
  directory.claim('sam', id);
  directory.register(sam.subject, id);
  await owner(id).signIn({ id, name: 'sam', displayName: 'Sam', ...sam });
  const session = (await sessions.cookie(id)).split(';')[0];
  const call = async (path, body, cookie = '') => {
    const response = await app.fetch(
      new Request(APP + path, {
        method: body ? 'POST' : 'GET',
        headers: { Cookie: session + cookie, ...(body && { Origin: APP }) },
        body: body && new URLSearchParams(body),
      }),
    );
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  /** Connects a Google account the way a browser does, there and back. */
  const connectGoogle = async (who) => {
    next = who;
    const start = await call('/calendars/google', {});
    const cookie = start.headers.getSetCookie()[0].split(';')[0];
    return call('/auth/google?state=st&code=ok', null, '; ' + cookie);
  };
  const config = async () => JSON.parse((await owner(id).settings()).OWNER_CONFIG_JSON);
  return { call, connectGoogle, config, asked, directory, owner: owner(id) };
}

test('an owner starts with one calendar and can add another Google account to check', async (t) => {
  world(t);
  const a = await account();
  assert.match((await a.call('/')).text, /Your main Google calendar\./);
  assert.match(
    (await a.call('/calendars')).text,
    /I check your Google calendar\..*Bookings go here/,
  );
  const back = await a.connectGoogle(work);
  const added = a.owner.calendars()[1].id;
  assert.equal(back.headers.get('Location'), '/calendars?open=' + added);
  assert.deepEqual(
    a.asked,
    [GOOGLE_BUSY_SCOPES],
    'a further account is only asked when it is busy',
  );
  assert.ok(!GOOGLE_BUSY_SCOPES.some((s) => s.endsWith('owned')));
  const config = await a.config();
  assert.equal(config.destination, sam.email, 'bookings still go to the main calendar');
  assert.deepEqual(
    config.google.map((g) => g.account),
    [sam.email, work.email],
  );
  assert.equal(a.directory.ownerOfSubject(work.subject), null, 'it is not a way to sign in');
  assert.match((await a.connectGoogle(sam)).text, /already checking/);
});

test('another calendar in an account is added by its ID, once Google says it can be read', async (t) => {
  world(t);
  const a = await account();
  const add = (calendar, account = sam.email) =>
    a.call('/calendars/calendar', { account, calendar });
  assert.equal((await add('family@group.calendar.google.test')).status, 303);
  assert.match(
    (await add('missing@group.calendar.google.test')).text,
    /couldn’t find that calendar/,
  );
  assert.match((await add('family@group.calendar.google.test')).text, /already checking/);
  assert.equal((await add('x@y.test', 'stranger@example.test')).status, 400);
  assert.deepEqual((await a.config()).google[0].calendars, [
    { calendar_id: sam.email },
    { calendar_id: 'family@group.calendar.google.test' },
  ]);
  await a.call('/calendars/remove', { id: 'main', calendar: 'family@group.calendar.google.test' });
  assert.equal((await a.config()).google[0].calendars.length, 1);
});

test('Apple calendars connect with an app-specific password, and the owner picks which count', async (t) => {
  world(t);
  const a = await account();
  const connect = (password) =>
    a.call('/calendars/apple', { account: 'Sam@iCloud.test', password });
  assert.match((await connect('my real password!')).text, /app-specific password/);
  assert.match((await connect('zzzz-zzzz-zzzz-zzzz')).text, /app-specific password/);
  assert.equal(a.owner.calendars().length, 1, 'a refused password connects nothing');
  assert.equal((await connect('ABCD efgh ijkl mnop')).status, 303);
  const [, apple] = a.owner.calendars();
  assert.deepEqual(
    apple.items.map((i) => [i.name, i.on]),
    [
      ['Home', true],
      ['Kids', true],
    ],
  );
  await a.call('/calendars/choose', { id: apple.id, on: '/1/home/' });
  assert.deepEqual((await a.config()).apple, [
    { account: 'sam@icloud.test', password: PASSWORD, skip: ['/1/kids/'] },
  ]);
  await connect(PASSWORD);
  assert.equal(a.owner.calendars().length, 2, 'connecting again renews the same account');
  assert.deepEqual((await a.config()).apple[0].skip, ['/1/kids/'], 'and keeps the choice');
});

test('no page, record or message shows a password, a link or a grant', async (t) => {
  world(t);
  const a = await account();
  await a.connectGoogle(work);
  await a.call('/calendars/apple', { account: 'sam@icloud.test', password: PASSWORD });
  await a.call('/calendars/feed', { link: 'webcal://team.example.test/s3cret.ics', name: 'Team' });
  assert.deepEqual((await a.config()).feeds[0].url, 'https://team.example.test/s3cret.ics');
  const shown =
    JSON.stringify(a.owner.describe()) +
    JSON.stringify(a.owner.calendars()) +
    (await a.call('/')).text +
    (await a.call('/calendars')).text;
  assert.match(shown, /Team/);
  assert.doesNotMatch(shown, /abcd-efgh|s3cret|refresh-work/);
});

test('a calendar that can’t be read is not connected, and one that stops working is named', async (t) => {
  const w = world(t);
  const a = await account();
  const add = (link) => a.call('/calendars/feed', { link, name: 'Team' });
  w.down.add('team.example.test');
  assert.match((await add('webcal://team.example.test/a.ics')).text, /couldn’t read/);
  assert.match((await add('team fixtures')).text, /doesn’t look like a calendar link/);
  assert.equal(a.owner.calendars().length, 1);
  w.down.clear();
  assert.equal((await add('webcal://team.example.test/a.ics')).status, 303);
  assert.match((await add('https://team.example.test/a.ics')).text, /already checking/);

  a.owner.billing({ status: 'active' });
  const visit = () => a.owner.fetch(new Request('https://sam.askforatime.test/30min'));
  assert.equal((await visit()).status, 200);
  assert.doesNotMatch((await a.call('/calendars')).text, /can’t read/);
  // A new version of the record starts with nothing kept from the link.
  a.owner.update({});
  w.down.add('team.example.test');
  const closed = await visit();
  assert.equal(closed.status, 503, 'guests see no times rather than wrong ones');
  assert.doesNotMatch(await closed.text(), /Team|team\.example/, 'and not whose calendar it was');
  assert.match((await a.call('/')).text, /I can’t read “Team”\..*Fix my calendars/);
  const page = (await a.call('/calendars')).text;
  assert.match(page, /<h1>I can’t read “Team”\.<\/h1>/);
  assert.equal(page.match(/class="failing"/g).length, 1);
  assert.ok(page.indexOf('class="failing"') < page.indexOf(sam.email), 'the problem comes first');
  w.down.clear();
  assert.equal((await visit()).status, 200);
  assert.doesNotMatch((await a.call('/calendars')).text, /can’t read/);
});

test('an owner is emailed once when a calendar stays unreadable, and again only if it breaks anew', async (t) => {
  const w = world(t),
    HALF_HOUR = 30 * 60000;
  let now = Date.now();
  const errors = t.mock.method(console, 'error', () => {});
  const a = await account({ clock: () => now });
  await a.call('/calendars/feed', { link: 'webcal://team.example.test/s3cret.ics', name: 'Team' });
  await a.call('/calendars/apple', { account: 'sam@icloud.test', password: PASSWORD });
  a.owner.billing({ status: 'active' });
  const visit = () => a.owner.fetch(new Request('https://sam.askforatime.test/30min'));
  const wait = async (ms) => {
    now += ms;
    await a.owner.alarm();
  };
  /** Forgets what the link kept, such as a calendar link's last answer. */
  const forget = () => a.owner.update({});

  // A hiccup that passes before anyone needs to know is not mail.
  forget();
  w.down.add('team.example.test');
  assert.equal((await visit()).status, 503);
  await new Promise(setImmediate);
  assert.equal(await a.owner.storage.getAlarm(), now + HALF_HOUR, 'it looks again by itself');
  await wait(HALF_HOUR / 2);
  assert.equal(w.mail.length, 0);
  w.down.clear();
  forget();
  await wait(HALF_HOUR);
  assert.equal(w.mail.length, 0);
  assert.equal((await visit()).status, 200);

  // One that stays is, even when no guest comes back.
  forget();
  w.down.add('team.example.test').add('api.resend.com');
  await visit();
  await wait(HALF_HOUR);
  assert.equal(w.mail.length, 0);
  assert.match(errors.mock.calls.at(-1).arguments.join(' '), /Calendar notice not sent/);
  w.down.delete('api.resend.com');
  await wait(2 * HALF_HOUR);
  assert.equal(w.mail.length, 1, 'mail that could not be sent is tried again');
  const [mail] = w.mail;
  assert.deepEqual(mail.to, [sam.email]);
  assert.equal(mail.reply_to, 'hello@askforatime.test');
  assert.match(mail.subject, /^Your link is showing no times/);
  for (const version of [mail.html, mail.text]) {
    assert.match(version, /Team/);
    assert.match(version, /Check that the link still opens/);
    assert.ok(version.includes('https://my.askforatime.test/calendars'));
    assert.doesNotMatch(version, /s3cret|sam@icloud|abcd-efgh/, 'only what fails, and no secret');
  }
  for (let i = 0; i < 5; i++) {
    await visit();
    await wait(4 * HALF_HOUR);
  }
  assert.equal(w.mail.length, 1, 'one failure is one email');

  // Another calendar failing later is news, and so is the first one breaking a second time.
  w.down.add('caldav.icloud.com');
  await visit();
  await wait(HALF_HOUR);
  assert.equal(w.mail.length, 2);
  assert.match(w.mail[1].text, /sam@icloud\.test/);
  assert.doesNotMatch(w.mail[1].text, /Team/);
  w.down.clear();
  forget();
  assert.equal((await visit()).status, 200);
  forget();
  w.down.add('team.example.test');
  await visit();
  await wait(HALF_HOUR);
  assert.equal(w.mail.length, 3);
  assert.equal(new Set(w.mail.map((m) => m.key)).size, 3);
});

test('a paused link has nobody waiting, so its calendars are not mail', async (t) => {
  const w = world(t);
  let now = Date.now();
  const a = await account({ clock: () => now });
  a.owner.billing({ status: 'active' });
  w.down.add('oauth2.googleapis.com').add('www.googleapis.com');
  await a.owner.fetch(new Request('https://sam.askforatime.test/30min'));
  a.owner.update({ paused: true });
  now += 60 * 60000;
  await a.owner.alarm();
  assert.equal(w.mail.length, 0);
  a.owner.update({ paused: false });
  await a.owner.alarm();
  assert.equal(w.mail.length, 1);
  assert.match(w.mail[0].text, /Sign in with Google again/);
});

test('disconnecting revokes a Google account, unless it has a link of its own', async (t) => {
  const w = world(t);
  const a = await account();
  const last = () => a.owner.calendars().at(-1).id;
  await a.connectGoogle(work);
  await a.call('/calendars/remove', { id: last() });
  assert.deepEqual(w.revoked, [work.refresh]);
  await a.connectGoogle(work);
  a.directory.register(work.subject, 'owner-2');
  await a.call('/calendars/remove', { id: last() });
  assert.deepEqual(w.revoked, [work.refresh]);
  assert.equal(a.owner.calendars().length, 1);
});

test('signing in again keeps connected calendars and signed-in phones', async (t) => {
  world(t);
  const a = await account();
  await a.connectGoogle(work);
  await a.owner.addDevice('phone', 'Sam’s phone');
  await a.owner.signIn({ id: 'owner-1', ...sam });
  assert.equal(a.owner.calendars().length, 2);
  assert.equal(a.owner.describe().devices.length, 1);
});

test('a connected calendar can only be added by the owner, from the account page', async (t) => {
  world(t);
  const a = await account();
  for (const path of ['google', 'calendar', 'apple', 'feed', 'choose', 'remove']) {
    const signedOut = await a.call('/calendars/' + path, {}, '; __Host-aft=none');
    assert.equal(signedOut.headers.get('Location'), '/', path);
  }
});

test('a Microsoft account connects with all its calendars, and the owner picks which count', async (t) => {
  const w = world(t);
  const a = await account();
  const start = await a.call('/calendars/microsoft', {});
  const asked = new URL(start.headers.get('Location'));
  assert.equal(asked.hostname, 'login.microsoftonline.com');
  assert.match(asked.searchParams.get('scope'), /Calendars\.ReadBasic$/);
  const cookie = '; ' + start.headers.getSetCookie()[0].split(';')[0];
  const state = asked.searchParams.get('state');
  const back = (query) => a.call('/auth/microsoft?' + query, null, cookie);
  await back('state=forged&code=c');
  assert.equal(a.owner.calendars().length, 1);
  const refused = await back('state=' + state + '&error=access_denied');
  assert.match(refused.text, /administrator may need to approve/);
  const connected = await back('state=' + state + '&code=c');
  const [, office] = a.owner.calendars();
  assert.equal(connected.headers.get('Location'), '/calendars?open=' + office.id);
  assert.deepEqual(
    [office.name, ...office.items.map((i) => i.name)],
    ['sam@office.test', 'Calendar', 'Holidays'],
  );
  await a.call('/calendars/choose', { id: office.id, on: 'cal-A' });
  assert.deepEqual((await a.config()).outlook, [{ mailbox: 'sam@office.test', skip: ['cal-B'] }]);
  a.owner.billing({ status: 'active' });
  w.seen.length = 0;
  const visit = await a.owner.fetch(new Request('https://sam.askforatime.test/30min'));
  assert.equal(visit.status, 200);
  const read = w.seen.filter((u) => u.includes('/calendarView'));
  assert.ok(read.length === 1 && read[0].includes('/me/calendars/cal-A/'));
  const kept = () => a.owner.storage.sql.exec('SELECT label FROM grants').toArray().length;
  assert.equal(kept(), 1, 'Microsoft renewed the grant');
  await a.call('/calendars/remove', { id: office.id });
  assert.equal(kept(), 0);
  assert.deepEqual(w.revoked, []);
});

test('the calendars page has one line per account, and its switches save by themselves', async (t) => {
  world(t);
  const a = await account();
  await a.call('/calendars/apple', { account: 'sam@icloud.test', password: PASSWORD });
  const [, apple] = a.owner.calendars();
  const open = (await a.call('/calendars?open=' + apple.id)).text;
  assert.match(open, /<h1>I check all 3 of your calendars\.<\/h1>/);
  assert.match(open, /Checking all 2: Home and Kids/);
  assert.equal(open.match(/<details open>/g).length, 1);
  assert.equal(open.match(/role="switch"[^>]* checked/g).length, 2);

  const flip = await a.call('/calendars/choose', { id: apple.id, on: '/1/home/', live: '1' });
  assert.deepEqual(JSON.parse(flip.text), {
    headline: 'I check 2 of your 3 calendars.',
    summary: 'Checking 1 of 2: Home',
  });
  assert.deepEqual((await a.config()).apple[0].skip, ['/1/kids/']);
  assert.match((await a.call('/')).text, /2 of 3, in Google and Apple\./);
  const none = await a.call('/calendars/choose', { id: apple.id, live: '1' });
  assert.equal(JSON.parse(none.text).summary, 'Not checking any of 2');
  const gone = await a.call('/calendars/choose', { id: 'nothing', live: '1' });
  assert.equal(gone.status, 404, 'a switch for a removed account says it did not save');
  const plain = await a.call('/calendars/choose', { id: apple.id, on: '/1/home/' });
  assert.equal(plain.headers.get('Location'), '/calendars?open=' + apple.id, 'without script');
});

test('each kind of calendar has its own step, and reconnecting Apple fills in the account', async (t) => {
  world(t);
  const a = await account();
  const choices = (await a.call('/calendars/add')).text;
  for (const kind of ['google', 'microsoft', 'apple', 'feed']) {
    assert.ok(choices.includes('href="/calendars/add/' + kind + '"'));
    assert.equal((await a.call('/calendars/add/' + kind)).status, 200);
  }
  for (const path of ['add/other', 'add/constructor', 'add/apple/x', 'other'])
    assert.equal((await a.call('/calendars/' + path)).status, 404, path);
  await a.call('/calendars/apple', { account: 'sam@icloud.test', password: PASSWORD });
  const again = await a.call('/calendars/add/apple?again=' + a.owner.calendars()[1].id);
  assert.match(again.text, /value="sam@icloud\.test"/);
  for (const path of ['', '/add', '/add/apple']) {
    const signedOut = await a.call('/calendars' + path, null, '; __Host-aft=none');
    assert.equal(signedOut.headers.get('Location'), '/');
  }
});
