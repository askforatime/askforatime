import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from './support.js';
import { fakeGoogle } from './fake-google.js';
import { createService } from '../src/service.js';
import { BookingApp } from '../src/app.js';
import { SelfHostedOwner } from '../src/selfhost/owner.js';

const LINK = 'https://book.example.test';
const CODE = 'a long setup code';
const ID = '123-abc.apps.googleusercontent.com';
const SECRET = 'GOCSPX-secret';

/** A self-hosted link and one browser that keeps its cookies. */
function link(t, { env = {}, storage = store(), options } = {}) {
  const google = fakeGoogle();
  t.after(google.restore);
  const service = createService(storage, { SETUP_CODE: CODE, ...env }, options);
  const jars = new Map();
  const call = async (path, { body, method = body ? 'POST' : 'GET', at = LINK, headers } = {}) => {
    const jar = jars.get(at) ?? jars.set(at, new Map()).get(at);
    const response = await service.fetch(
      new Request(at + path, {
        method,
        redirect: 'manual',
        headers: {
          ...(method === 'POST' && { Origin: at }),
          Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
          ...headers,
        },
        body: body && (body instanceof FormData ? body : new URLSearchParams(body)),
      }),
    );
    for (const c of response.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return {
      status: response.status,
      text: await response.text(),
      to: response.headers.get('Location'),
    };
  };
  /** Goes to Google from `path` and comes back with its answer. */
  const signIn = async (path, { at = LINK, body } = {}) => {
    const { to } = await call(path, { at, body });
    const asked = new URL(to);
    return {
      asked,
      back: await call('/setup/auth/google?code=ok&state=' + asked.searchParams.get('state'), {
        at,
      }),
    };
  };
  const setUp = async () => {
    await call('/setup/code', { body: { code: CODE } });
    await call('/setup/app', { body: { id: ID, secret: SECRET } });
    return signIn('/setup/connect', { body: { zone: 'Europe/Madrid' } });
  };
  return { service, google, call, signIn, setUp, storage, jars };
}
const googleFile = (app) => {
  const form = new FormData();
  form.set('file', new File([JSON.stringify(app)], 'client_secret.json'));
  return form;
};

test('an owner goes from nothing to an open link in the browser', async (t) => {
  const { call, signIn, google, service } = link(t);
  assert.match((await call('/')).text, /not set up yet/i);
  assert.match((await call('/setup')).text, /name="code"/);
  assert.equal((await call('/setup/code', { body: { code: CODE } })).to, '/setup');

  const one = await call('/setup');
  assert.match(one.text, /Step 1 of 3/);
  assert.match(one.text, /Publish app[^]*In production/);
  assert.match(one.text, />https:\/\/book\.example\.test\/setup\/auth\/google</);
  await call('/setup/app', {
    body: googleFile({
      web: {
        client_id: ID,
        client_secret: SECRET,
        redirect_uris: [LINK + '/setup/auth/google'],
      },
    }),
  });
  const two = await call('/setup');
  assert.match(two.text, /Step 2 of 3/);
  // Google shows its refusals on its own page and never sends the owner back, so step 2 covers them.
  assert.match(two.text, /Access blocked[^]*auth\/audience[^]*Publish app/);

  google.secret = SECRET;
  const { asked, back } = await signIn('/setup/connect', { body: { zone: 'Europe/Madrid' } });
  assert.equal(asked.searchParams.get('client_id'), ID);
  assert.equal(asked.searchParams.get('redirect_uri'), LINK + '/setup/auth/google');
  assert.match(asked.searchParams.get('scope'), /calendar\.events\.owned.*gmail\.send/);
  assert.equal(back.to, '/setup?welcome=1');

  const three = await call('/setup?welcome=1');
  assert.match(three.text, /Step 3 of 3/);
  assert.match(three.text, /You’re all set, Sam Lee!/);
  assert.match(three.text, /<option value="Europe\/Madrid" selected/);
  assert.doesNotMatch(three.text, /(action|href|src)="\/(?!setup|fonts|apple|"|preview)/);

  const page = await call('/30min');
  assert.equal(page.status, 200);
  assert.match(page.text, /Sam Lee/);
  const described = JSON.parse((await call('/api/v1/service.describe')).text);
  assert.equal(JSON.stringify(described).includes('Sam Lee'), true);
  assert.equal(google.mail.length, 0);
  assert.ok(service.record.ownerToken);
});

test('nobody claims a link without its setup code', async (t) => {
  const { call, signIn, service } = link(t);
  for (const path of ['/setup/app', '/setup/calendars', '/setup/auth/google?code=ok&state=x'])
    assert.equal((await call(path)).to, '/setup', path);
  for (const path of ['/setup/app', '/setup/connect', '/setup/settings', '/setup/check'])
    assert.equal((await call(path, { body: { id: ID, secret: SECRET } })).to, '/setup', path);
  for (let i = 0; i < 10; i++)
    assert.match((await call('/setup/code', { body: { code: 'wrong' + i } })).text, /isn’t the/);
  // Ten wrong ones, and even the right one waits.
  assert.match((await call('/setup/code', { body: { code: CODE } })).text, /isn’t the/);
  // Even with a Google app in place, signing in to Google alone claims nothing.
  await service.saveGoogleClient(ID, SECRET);
  const { back } = await signIn('/setup/signin');
  assert.equal(back.to, '/setup');
  assert.equal(service.record, null);
});

test('a form from another site changes nothing', async (t) => {
  const { call, setUp, service } = link(t);
  await setUp();
  const headers = { Origin: 'https://evil.example' };
  for (const path of ['/setup/pause', '/setup/app', '/setup/code'])
    assert.equal((await call(path, { body: { paused: '1' }, headers })).status, 403);
  assert.equal(service.record.paused, false);
});

test('a missing or short setup code opens nothing and says what to do', async (t) => {
  for (const code of ['', 'short']) {
    const { call } = link(t, { env: { SETUP_CODE: code } });
    assert.match((await call('/setup')).text, /SETUP_CODE|at least 12/);
    assert.equal((await call('/setup/code', { body: { code } })).status, 200);
    assert.equal((await call('/setup/app')).to, '/setup');
  }
});

test('the code a server made works once: the first sign-in retires it', async (t) => {
  const { service, call, signIn } = link(t, { env: { SETUP_CODE: '' } });
  const code = service.codeToShow();
  assert.match(code, /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
  assert.equal(service.codeToShow(), code);
  await call('/setup/code', { body: { code } });
  await call('/setup/app', { body: { id: ID, secret: SECRET } });
  await signIn('/setup/connect', { body: { zone: '' } });
  assert.equal(service.codeToShow(), null);
  assert.equal(await service.opens(code, 'elsewhere'), false);
});

test('only the Google account that set the link up signs in to it', async (t) => {
  const { google, call, setUp, signIn, jars } = link(t);
  await setUp();
  jars.clear();
  assert.match((await call('/setup')).text, /Is it you\?/);
  google.account = { email: 'eve@example.test', name: 'Eve', subject: 'g-2' };
  assert.match((await signIn('/setup/signin')).back.text, /belongs to another Google account/);
  assert.equal((await call('/setup/calendars')).to, '/setup');
  google.account = { email: 'sam@example.test', name: 'Sam Lee', subject: 'g-1' };
  assert.equal((await signIn('/setup/signin')).back.to, '/setup');
  assert.match((await call('/setup')).text, /Hi, Sam Lee!/);
});

test('the wrong Google file is turned down with the reason', async (t) => {
  const { call, service } = link(t);
  await call('/setup/code', { body: { code: CODE } });
  const send = async (app) => (await call('/setup/app', { body: googleFile(app) })).text;
  assert.match(await send({ installed: { client_id: ID } }), /is a Desktop app/);
  assert.match(
    await send({ web: { client_id: ID, client_secret: SECRET, redirect_uris: [] } }),
    /doesn’t list the address/,
  );
  assert.match(await send('nonsense'), /need the file from Google/);
  assert.equal(service.googleClientId, undefined);
});

test('an API left off at Google is named, and checking again clears it', async (t) => {
  const { google, call, setUp } = link(t);
  google.off.add('gmail');
  await setUp();
  assert.match((await call('/setup')).text, /Google’s Gmail API is off/);
  google.off.add('calendar');
  await call('/setup/check', { body: { x: '1' } });
  assert.match((await call('/setup')).text, /Google’s Calendar and Gmail APIs are off/);
  google.off.clear();
  await call('/setup/check', { body: { x: '1' } });
  assert.doesNotMatch((await call('/setup')).text, /APIs? (is|are) off/);
  assert.equal(google.mail.length, 0, 'the check sends nothing');
});

test('a Google app with the wrong secret, or a box left empty, says so and keeps going', async (t) => {
  const { google, call, signIn, service } = link(t);
  await call('/setup/code', { body: { code: CODE } });
  await call('/setup/app', { body: { id: ID, secret: SECRET } });
  google.secret = 'another';
  assert.match((await signIn('/setup/connect', { body: {} })).back.text, /didn’t accept your app/);
  google.secret = null;
  google.scope = 'openid https://www.googleapis.com/auth/calendar.events.freebusy';
  assert.match((await signIn('/setup/connect', { body: {} })).back.text, /tick every box/);
  assert.equal(service.record, null);
});

test('hours, pause and calendars are changed on the same page as the hosted service', async (t) => {
  const { call, setUp, service } = link(t);
  await setUp();
  await call('/setup/settings', {
    body: [
      ['displayName', 'Sam'],
      ['zone', 'Asia/Tokyo'],
      ['days', 'mon'],
      ['start', '10:00'],
      ['end', '12:00'],
      ['lengths', '60'],
    ],
  });
  assert.equal(service.record.settings.zone, 'Asia/Tokyo');
  assert.equal((await call('/60min')).status, 200);
  assert.equal((await call('/30min')).status, 404);
  assert.match((await call('/setup/calendars')).text, /I check your Google calendar/);
  assert.match((await call('/setup/calendars/add')).text, /href="\/setup\/calendars\/add\/apple"/);
  await call('/setup/pause', { body: { paused: '1' } });
  assert.match((await call('/60min')).text, /isn’t taking bookings/);
});

test('the parts of the account page that sell the hosted service are not there', async (t) => {
  const { call, setUp } = link(t);
  await setUp();
  for (const path of ['checkout', 'billing', 'delete', 'start', 'stripe/webhook', 'app/token'])
    assert.equal((await call('/setup/' + path, { body: { a: '1' } })).status, 404, path);
  assert.doesNotMatch((await call('/setup')).text, /Stripe|\$|Delete/);
});

test('POLICY_JSON replaces the hours on the page', async (t) => {
  const policy = {
    owner_zone: 'UTC',
    defaults: {
      weekly_hours: { mon: [['09:00', '10:00']] },
      horizon_days: 30,
      notice_minutes: 0,
      buffer_before_minutes: 0,
      buffer_after_minutes: 0,
    },
    event_types: { intro: { minutes: 30, step_minutes: 30, title: 'Intro' } },
  };
  const { call, setUp } = link(t, { env: { POLICY_JSON: JSON.stringify(policy) } });
  await setUp();
  assert.equal((await call('/intro')).status, 200);
  assert.match((await call('/setup')).text, /come from <code>POLICY_JSON/);
});

test('a price in POLICY_JSON is charged with the Stripe key from the settings', async (t) => {
  const policy = {
    owner_zone: 'UTC',
    defaults: {
      weekly_hours: { mon: [['09:00', '10:00']] },
      horizon_days: 30,
      notice_minutes: 0,
      buffer_before_minutes: 0,
      buffer_after_minutes: 0,
    },
    event_types: { advice: { minutes: 30, step_minutes: 30, price: '150 USD' } },
  };
  const env = { POLICY_JSON: JSON.stringify(policy), STRIPE_SECRET_KEY: 'rk_test_1' };
  const { call, setUp, service } = link(t, { env });
  await setUp();
  assert.match((await call('/advice')).text, /\$150/);
  assert.ok((await service.app()).engine.provider.stripe);
});

test('a link moves when its owner opens the setup page at a new address', async (t) => {
  const { call, setUp, service } = link(t);
  await setUp();
  const at = 'https://new.example.test';
  assert.equal((await call('/30min', { at })).status, 404);
  assert.equal((await call('/setup/code', { at, body: { code: 'wrong' } })).to, null);
  assert.equal(service.origin, LINK);
  assert.equal((await call('/setup/code', { at, body: { code: CODE } })).to, '/setup/app?moved=1');
  assert.match(
    (await call('/setup/app?moved=1', { at })).text,
    />https:\/\/new\.example\.test\/setup\/auth\/google</,
  );
  assert.equal((await call('/30min', { at })).status, 200);
  assert.equal((await call('/manage/x?a=1')).to, at + '/manage/x?a=1');
});

test('the settings survive a restart, and the stored Google secrets are sealed', async (t) => {
  const { setUp, storage, service } = link(t);
  await setUp();
  const kept = JSON.stringify(storage.sql.exec('SELECT * FROM hosted').toArray());
  assert.ok(!kept.includes(SECRET) && !kept.includes('"refresh"refresh'));
  const again = createService(storage, { SETUP_CODE: CODE });
  assert.equal(again.key, service.key);
  assert.equal((await again.fetch(new Request(LINK + '/30min'))).status, 200);
});

test('a guest books, and the invitation goes out from the owner’s Gmail', async (t) => {
  const { call, setUp, google } = link(t);
  await setUp();
  const { offer, slots } = JSON.parse(
    (await call('/api/v1/availability.list?event_type=30min&time_zone=UTC')).text,
  );
  const booked = await call('/30min', {
    body: {
      action: 'book',
      offer,
      start: String(Date.parse(slots.at(-1).start)),
      email: 'dana@example.test',
    },
  });
  assert.match(booked.to ?? /<h1>.*?<\/h1>/.exec(booked.text)[0], /^\/manage\//);
  assert.match((await call(booked.to)).text, /meet\.google\.com\/abc-defg-hij/);
  assert.equal(google.mail.length, 1);
  assert.match(google.mail[0], /^From: sam@example\.test\r\nTo: dana@example\.test/);
});

test('an owner hears by their own Gmail about a calendar that can’t be read', async (t) => {
  let now = Date.now();
  const { setUp, google, service, call } = link(t, { options: { clock: () => now } });
  await setUp();
  google.off.add('calendar');
  await call('/30min');
  now += 31 * 60000;
  await service.alarm();
  assert.equal(google.mail.length, 1);
  assert.match(google.mail[0], /^From: sam@example\.test\r\nTo: sam@example\.test/);
  const text = Buffer.from(/base64\r\n\r\n([\s\S]*?)\r\n--/.exec(google.mail[0])[1], 'base64');
  assert.match(text.toString(), /https:\/\/book\.example\.test\/setup\/calendars/);
});

test('a deployment with OWNER_CONFIG_JSON runs from its settings, as before', () => {
  const env = {
    PUBLIC_ORIGIN: LINK,
    BOOKING_KEY: btoa('k'.repeat(32)),
    OWNER_CONFIG_JSON: JSON.stringify({
      destination: 'a@b.test',
      google: [{ account: 'a@b.test', calendars: [{ calendar_id: 'a@b.test' }] }],
    }),
    OAUTH_CLIENTS_JSON: '{}',
    POLICY_JSON: JSON.stringify({
      30: {
        owner_zone: 'UTC',
        weekly_hours: { mon: [['09:00', '10:00']] },
        horizon_days: 7,
        step_minutes: 30,
        notice_minutes: 0,
        buffer_before_minutes: 0,
        buffer_after_minutes: 0,
      },
    }),
  };
  assert.ok(createService(store(), env) instanceof BookingApp);
  assert.ok(createService(store(), {}) instanceof SelfHostedOwner);
});
