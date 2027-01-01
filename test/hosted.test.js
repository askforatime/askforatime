import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeProvider, guest, monday, store } from './support.js';
import { Directory } from '../src/hosted/directory.js';
import { normalName, nameOfHost } from '../src/hosted/names.js';
import {
  HostedOwner,
  checkSettings,
  ownerKey,
  policyOf,
  DEFAULT_SETTINGS,
} from '../src/hosted/owner.js';
import { Console } from '../src/hosted/console.js';
import { Sessions } from '../src/hosted/session.js';
import { AppCodes, digest } from '../src/hosted/devices.js';
import { GoogleSignIn } from '../src/hosted/google.js';
import { form } from '../src/core/providers/stripe.js';
import { Billing, planChange } from '../src/hosted/stripe.js';
import { ResendMail } from '../src/core/providers/resend.js';
import { Branding } from '../src/core/branding.js';
import { EventTypes } from '../src/core/event-types.js';

const KEY = btoa('h'.repeat(32));
const env = {
  HOSTED_KEY: KEY,
  HOSTED_DOMAIN: 'askforatime.test',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'tim@askforatime.test',
  PRIVACY_URL: 'https://askforatime.test/privacy/',
};
const APP = 'https://my.askforatime.test';
const person = {
  subject: 'google-sub-1',
  email: 'sam@example.test',
  displayName: 'Sam',
  refresh: 'refresh-1',
};

/** A storage stand-in that can also be wiped, as a Durable Object's can. */
function wipeable() {
  const s = store();
  s.deleteAll = async () => {
    for (const { name } of s.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .toArray())
      s.sql.exec('DROP TABLE "' + name + '"');
  };
  return s;
}

function hosted({ now = monday, places } = {}) {
  const directory = new Directory(store().sql);
  const owners = new Map();
  const { provider, sent } = fakeProvider();
  const owner = (id) => {
    if (!owners.has(id))
      owners.set(id, new HostedOwner(wipeable(), env, { provider, clock: () => now }));
    return owners.get(id);
  };
  const checkouts = [];
  const billing = new Billing({
    secretKey: 'sk_test',
    webhookSecret: 'whsec_test',
    yearlyPrice: 'price_year',
    monthlyPrice: 'price_month',
    trialPrice: 'price_trial',
    trialDays: 30,
    origin: APP,
  });
  // Stripe's checkouts, by id: each starts open, and a test moves it on by setting its status.
  const stripe = new Map();
  billing.checkout = async (id, email, period) => {
    checkouts.push({ id, email, period });
    const session = { id: 'cs_' + checkouts.length, status: 'open' };
    session.url = 'https://checkout.stripe.com/c/pay/' + session.id;
    stripe.set(session.id, session);
    return { id: session.id, url: session.url };
  };
  billing.session = async (id) => {
    const session = stripe.get(id);
    if (!session || session.status === 'down') throw new Error('Stripe is down');
    return { status: session.status, url: session.status === 'open' ? session.url : null };
  };
  const google = {
    async start() {
      return {
        url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1',
        state: 'st',
        verifier: 've',
      };
    },
    async finish(code) {
      return code === 'denied' ? { missing: ['calendar'] } : person;
    },
  };
  const sessions = new Sessions(KEY, () => now);
  const app = new Console({
    origin: APP,
    linkDomain: env.HOSTED_DOMAIN,
    places,
    directory,
    owner,
    google,
    billing,
    sessions,
    codes: new AppCodes(KEY, () => now),
  });
  let cookie = '';
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const response = await app.fetch(
      new Request(APP + path, {
        method,
        headers: {
          ...(method === 'POST' && { Origin: APP }),
          ...(cookie && { Cookie: cookie }),
          ...headers,
        },
        body: body && new URLSearchParams(body),
      }),
    );
    for (const c of response.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';');
      const [name, value] = pair.split('=');
      const jar = Object.fromEntries(
        cookie
          .split('; ')
          .filter(Boolean)
          .map((p) => p.split(/=(.*)/s).slice(0, 2)),
      );
      if (value) jar[name] = value;
      else delete jar[name];
      cookie = Object.entries(jar)
        .map(([k, v]) => k + '=' + v)
        .join('; ');
    }
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  /** A phone app's JSON call to the account host. */
  const api = async (path, { body, key } = {}) => {
    const response = await app.fetch(
      new Request(APP + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(body && { 'Content-Type': 'application/json' }),
          ...(key && { Authorization: 'Bearer ' + key }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return { app, call, api, directory, owner, owners, sent, checkouts, billing, stripe };
}

async function signedUp(h, name = 'sam') {
  await h.call('/start', { method: 'POST', body: { name } });
  return h.call('/auth/google?state=st&code=ok');
}

test('a link name is 3 to 30 lowercase letters, digits or single hyphens, and not reserved', () => {
  assert.equal(normalName(' Sam '), 'sam');
  assert.equal(normalName('sam-lee2'), 'sam-lee2');
  for (const bad of ['ab', '2sam', 'sam-', 'sa--m', 'www', 'my', 'api', 'sam.lee', 'x'.repeat(31)])
    assert.equal(normalName(bad), '', bad);
  assert.equal(nameOfHost('sam.askforatime.test', 'askforatime.test'), 'sam');
  assert.equal(nameOfHost('a.b.askforatime.test', 'askforatime.test'), '');
  assert.equal(nameOfHost('sam.example.test', 'askforatime.test'), '');
  assert.equal(nameOfHost('www.askforatime.test', 'askforatime.test'), '');
});

test('the directory gives a name to one owner only and forgets an owner completely', () => {
  const d = new Directory(store().sql);
  assert.equal(d.claim('sam', 'o1'), true);
  assert.equal(d.claim('sam', 'o2'), false);
  assert.equal(d.claim('samuel', 'o1'), true, 'an owner may move to a free name');
  assert.equal(d.ownerOfName('sam'), null);
  assert.equal(d.register('sub', 'o1'), true);
  assert.equal(d.register('sub', 'o2'), false);
  d.linkCustomer('cus_1', 'o1');
  assert.equal(d.ownerOfCustomer('cus_1'), 'o1');
  d.forget('o1');
  assert.deepEqual(
    [d.ownerOfName('samuel'), d.ownerOfSubject('sub'), d.ownerOfCustomer('cus_1')],
    [null, null, null],
  );
});

test('each owner gets a booking key of their own, derived from the service key', async () => {
  const a = await ownerKey(KEY, 'o1'),
    b = await ownerKey(KEY, 'o2');
  assert.notEqual(a, b);
  assert.equal(atob(a).length, 32);
  assert.equal(await ownerKey(KEY, 'o1'), a);
});

test('the default hours make a valid policy, and settings are checked before they are kept', () => {
  const types = new EventTypes(policyOf(DEFAULT_SETTINGS));
  assert.equal(types.zone, 'America/New_York');
  assert.deepEqual(
    types.all().map((t) => t.slug),
    ['30min'],
  );
  assert.equal(types.rules.agents, 'confirm', 'assistants still need the guest to confirm');
  const ok = {
    zone: 'Europe/Paris',
    days: ['mon', 'zzz'],
    start: '08:00',
    end: '12:00',
    lengths: ['30', '60', '90'],
  };
  assert.deepEqual(checkSettings(ok), {
    zone: 'Europe/Paris',
    days: ['mon'],
    start: '08:00',
    end: '12:00',
    lengths: [30, 60],
  });
  assert.equal(checkSettings({ ...ok, zone: 'Mars/Base' }), null);
  assert.equal(checkSettings({ ...ok, start: '12:00', end: '08:00' }), null);
  assert.equal(checkSettings({ ...ok, days: [] }), null);
});

test('the account pages serve the brand fonts they ask for', async () => {
  const h = hosted();
  for (const name of ['nunito', 'baloo-2']) {
    const font = await h.call('/fonts/' + name + '.woff2');
    assert.equal(font.status, 200, name);
    assert.equal(font.headers.get('Content-Type'), 'font/woff2');
  }
  assert.equal((await h.call('/fonts/missing.woff2')).status, 404);
});

test('a new owner claims a name, signs in with Google and lands on their page', async () => {
  const h = hosted();
  const start = await h.call('/start', { method: 'POST', body: { name: 'Sam' } });
  assert.equal(start.status, 303);
  assert.match(start.headers.get('Location'), /^https:\/\/accounts\.google\.com\//);
  const back = await h.call('/auth/google?state=st&code=ok');
  assert.equal(back.status, 303);
  const id = h.directory.ownerOfName('sam');
  assert.ok(id);
  assert.equal(h.directory.ownerOfSubject(person.subject), id);
  const record = h.owner(id).describe();
  assert.equal(record.email, person.email);
  assert.notEqual(record.refresh, person.refresh, 'the refresh token is stored sealed');
  const home = await h.call('/');
  assert.match(home.text, /sam\.askforatime\.test/);
  assert.match(home.text, /Start for \$0\.99/);
});

test('once every place is taken, new people get the early list and owners still sign in', async () => {
  const h = hosted({ places: '1' });
  assert.match((await h.call('/')).text, /Continue with Google/, 'a place is open');
  await signedUp(h);
  await h.call('/signout', { method: 'POST' });
  const closed = await h.call('/');
  assert.match(closed.text, /askforatime\.com\/early-list\//);
  assert.doesNotMatch(closed.text, /Continue with Google/);
  const start = await h.call('/start', { method: 'POST', body: { name: 'dana' } });
  assert.equal(start.headers.get('Location'), null, 'Google is never asked');
  assert.match(start.text, /early-list/);
  await h.call('/signin');
  const back = await h.call('/auth/google?state=st&code=ok');
  assert.equal(back.status, 303, 'the owner is let in');
  assert.match((await h.call('/')).text, /sam\.askforatime\.test/);
});

test('the last place goes to whoever comes back from Google first', async () => {
  const h = hosted({ places: '1' });
  await h.call('/start', { method: 'POST', body: { name: 'dana' } });
  h.directory.claim('sam', 'someone-else');
  assert.match((await h.call('/auth/google?state=st&code=ok')).text, /early-list/);
  assert.equal(h.directory.ownerOfName('dana'), null);
});

test('a new owner starts in their browser time zone and can replace their owner key', async () => {
  const h = hosted();
  await h.call('/start', { method: 'POST', body: { name: 'sam', zone: 'America/Chicago' } });
  await h.call('/auth/google?state=st&code=ok');
  const id = h.directory.ownerOfName('sam');
  assert.equal(h.owner(id).describe().settings.zone, 'America/Chicago');
  const key = h.owner(id).describe().ownerToken;
  const home = await h.call('/');
  assert.match(home.text, /<option value="America\/Chicago" selected>/);
  assert.match(home.text, /<details><summary>Show my owner key/);
  const fresh = await h.call('/key', { method: 'POST' });
  assert.equal(fresh.headers.get('Location'), '/?key=new');
  assert.notEqual(h.owner(id).describe().ownerToken, key);
  const script = await h.call('/console.js');
  assert.match(script.headers.get('Content-Type'), /javascript/);
});

test("a zone that isn't one falls back to the default", async () => {
  const h = hosted();
  await h.call('/start', { method: 'POST', body: { name: 'sam', zone: 'Mars/Base' } });
  await h.call('/auth/google?state=st&code=ok');
  assert.equal(
    h.owner(h.directory.ownerOfName('sam')).describe().settings.zone,
    'America/New_York',
  );
});

test('a wrong state, a taken name or a refused calendar permission makes no owner', async () => {
  const h = hosted();
  await h.call('/start', { method: 'POST', body: { name: 'sam' } });
  await h.call('/auth/google?state=forged&code=ok');
  assert.equal(h.directory.ownerOfName('sam'), null);
  await h.call('/start', { method: 'POST', body: { name: 'sam' } });
  const denied = await h.call('/auth/google?state=st&code=denied');
  assert.equal(denied.status, 400);
  assert.equal(h.directory.ownerOfName('sam'), null);
  h.directory.claim('taken', 'someone');
  const taken = await h.call('/start', { method: 'POST', body: { name: 'taken' } });
  assert.match(taken.text, /taken is taken/);
});

test('a form posted from another site is refused', async () => {
  const h = hosted();
  const r = await h.call('/start', {
    method: 'POST',
    body: { name: 'sam' },
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(r.status, 403);
});

test('a link takes bookings only while its plan is on and it is not paused', async () => {
  const h = hosted();
  await signedUp(h);
  const id = h.directory.ownerOfName('sam'),
    owner = h.owner(id);
  const visit = () => owner.fetch(new Request('https://sam.askforatime.test/30min'));
  assert.equal((await visit()).status, 404);
  owner.billing({ status: 'trialing', subscription: 'sub_1', customer: 'cus_1' });
  const open = await visit();
  assert.equal(open.status, 200);
  assert.match(await open.text(), /Sam/);
  owner.update({ paused: true });
  assert.equal((await visit()).status, 404);
});

test('the hosted settings are the ones a self-hoster would deploy, with mail through Resend', async () => {
  const h = hosted();
  await signedUp(h);
  const owner = h.owner(h.directory.ownerOfName('sam'));
  const s = await owner.settings();
  assert.equal(s.PUBLIC_ORIGIN, 'https://sam.askforatime.test');
  assert.equal(s.MAIL_PROVIDER, 'resend');
  assert.equal(s.SURFACES, 'api,mcp,a2a');
  const grant = JSON.parse(s.OAUTH_GRANTS_JSON)['google:' + person.email];
  assert.equal(grant.refresh, person.refresh);
  assert.equal(grant.subject, person.subject);
  assert.ok(!grant.scopes.some((x) => x.includes('gmail')));
  assert.equal(JSON.parse(s.OWNER_CONFIG_JSON).destination, person.email);
});

function signed(billing, payload, t = Math.floor(monday / 1000)) {
  return crypto.subtle
    .importKey(
      'raw',
      new TextEncoder().encode(billing.webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    .then((key) => crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + payload)))
    .then((mac) => 't=' + t + ',v1=' + Buffer.from(mac).toString('hex'));
}

test('Stripe webhooks start and end a plan, and an unsigned one is refused', async () => {
  const h = hosted();
  await signedUp(h);
  const id = h.directory.ownerOfName('sam');
  await h.call('/checkout', { method: 'POST', body: { period: 'year' } });
  h.stripe.get('cs_1').status = 'complete';
  const send = async (event, signature) => {
    const payload = JSON.stringify(event);
    return h
      .call('/stripe/webhook', {
        method: 'POST',
        headers: { 'Stripe-Signature': signature ?? (await signed(h.billing, payload)) },
        body: undefined,
      })
      .then(() => payload);
  };
  // The webhook reads the raw body, so post it directly.
  const post = async (event, signature) => {
    const payload = JSON.stringify(event);
    return h.app.fetch(
      new Request(APP + '/stripe/webhook', {
        method: 'POST',
        headers: { 'Stripe-Signature': signature ?? (await signed(h.billing, payload)) },
        body: payload,
      }),
    );
  };
  void send;
  const realNow = Date.now;
  Date.now = () => monday;
  try {
    assert.equal(
      (await post({ type: 'checkout.session.completed', data: { object: {} } }, 't=1,v1=00'))
        .status,
      400,
    );
    await post({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: id, customer: 'cus_1', subscription: 'sub_1' } },
    });
    await post({
      type: 'customer.subscription.created',
      data: {
        object: {
          id: 'sub_1',
          customer: 'cus_1',
          status: 'trialing',
          current_period_end: 1800000000,
        },
      },
    });
    assert.equal(h.owner(id).describe().billing.status, 'trialing');
    assert.equal(h.owner(id).describe().billing.checkout, null);
    assert.match((await h.call('/')).text, /Plan: <strong>Trial<\/strong>/);
    assert.equal(h.directory.ownerOfCustomer('cus_1'), id);
    await post({
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled' } },
    });
    assert.equal(h.owner(id).describe().billing.status, 'canceled');
    assert.equal(h.owner(id).live, false);
    // The paid checkout no longer counts, so the owner can start a new plan.
    assert.match((await h.call('/')).text, /Start for \$0\.99/);
  } finally {
    Date.now = realNow;
  }
});

test('an owner picks a yearly or a monthly plan, and both start with the $0.99 trial', async () => {
  const h = hosted();
  await signedUp(h);
  const home = await h.call('/');
  assert.match(home.text, /Start for \$0\.99, then \$19\.99 a year/);
  assert.match(home.text, /Start for \$0\.99, then \$1\.99 a month/);
  await h.call('/checkout', { method: 'POST', body: { period: 'month' } });
  h.stripe.get('cs_1').status = 'expired';
  await h.call('/checkout', { method: 'POST', body: { period: 'week' } });
  assert.deepEqual(
    h.checkouts.map((c) => c.period),
    ['month', 'year'],
  );
  const asked = [];
  const billing = new Billing({
    yearlyPrice: 'py',
    monthlyPrice: 'pm',
    trialPrice: 'pt',
    origin: APP,
  });
  billing.call = async (path, fields) => (
    asked.push(fields),
    { id: 'cs_x', url: 'https://checkout.stripe.com/x' }
  );
  assert.deepEqual(await billing.checkout('o1', 'a@b.c', 'month'), {
    id: 'cs_x',
    url: 'https://checkout.stripe.com/x',
  });
  await billing.checkout('o1', 'a@b.c');
  assert.deepEqual(
    asked.map((f) => f.line_items[0].price),
    ['pm', 'py'],
  );
  assert.equal(asked[0].line_items[1].price, 'pt');
  assert.equal(asked[0].managed_payments, undefined);
  assert.deepEqual(new Billing({ yearlyPrice: 'py' }).periods, ['year']);
});

test('with Managed Payments on, checkout asks Stripe to sell as merchant of record', async () => {
  const asked = [];
  const billing = new Billing({
    yearlyPrice: 'py',
    trialPrice: 'pt',
    managedPayments: 'on',
    origin: APP,
  });
  billing.call = async (path, fields) => (
    asked.push(fields),
    { id: 'cs_x', url: 'https://checkout.stripe.com/x' }
  );
  await billing.checkout('o1', 'a@b.c');
  const fields = form(asked[0]);
  assert.equal(fields.get('managed_payments[enabled]'), 'true');
  const refused = ['automatic_tax', 'payment_method_types', 'customer_update', 'tax_id_collection'];
  for (const key of fields.keys()) {
    assert.ok(
      !refused.some((name) => key.startsWith(name)),
      key + ' is refused by Managed Payments',
    );
  }
  assert.equal(new Billing({ managedPayments: 'off' }).managedPayments, false);
});

test('a second Start goes back to the open checkout instead of a new one', async () => {
  const h = hosted();
  await signedUp(h);
  const first = await h.call('/checkout', { method: 'POST', body: { period: 'month' } });
  const again = await h.call('/checkout', { method: 'POST', body: { period: 'year' } });
  assert.equal(again.headers.get('Location'), first.headers.get('Location'));
  assert.equal(h.checkouts.length, 1);
});

test('after paying, the account page waits for Stripe and refuses a second checkout', async () => {
  const h = hosted();
  await signedUp(h);
  await h.call('/checkout', { method: 'POST', body: { period: 'month' } });
  h.stripe.get('cs_1').status = 'complete';
  const home = await h.call('/?welcome=1');
  assert.match(home.text, /Stripe is confirming your plan/);
  assert.match(home.text, /data-wait/);
  assert.doesNotMatch(home.text, /Start for \$0\.99/);
  const again = await h.call('/checkout', { method: 'POST', body: { period: 'year' } });
  assert.equal(new URL(again.headers.get('Location'), APP).pathname, '/');
  assert.equal(h.checkouts.length, 1);
});

test('once Stripe has confirmed the plan, the welcome note says the link is open', async () => {
  const h = hosted();
  await signedUp(h);
  const id = h.directory.ownerOfName('sam');
  h.owner(id).billing({
    status: 'trialing',
    subscription: 'sub_1',
    customer: 'cus_1',
    checkout: null,
  });
  const home = await h.call('/?welcome=1');
  assert.match(home.text, /Thanks! Your link is open and taking bookings\./);
  assert.doesNotMatch(home.text, /opens as soon as Stripe confirms/);
});

test('when Stripe cannot say how a checkout went, no second checkout starts', async () => {
  const h = hosted();
  await signedUp(h);
  await h.call('/checkout', { method: 'POST', body: { period: 'month' } });
  h.stripe.get('cs_1').status = 'down';
  const home = await h.call('/');
  assert.match(home.text, /Start for \$0\.99/);
  const again = await h.call('/checkout', { method: 'POST', body: { period: 'month' } });
  assert.equal(new URL(again.headers.get('Location'), APP).pathname, '/');
  assert.equal(h.checkouts.length, 1);
});

test('checkout asks Stripe for the yearly plan with the trial and the $0.99 charge', () => {
  const fields = form({
    mode: 'subscription',
    line_items: {
      0: { price: 'price_year', quantity: 1 },
      1: { price: 'price_trial', quantity: 1 },
    },
    subscription_data: { trial_period_days: 30, metadata: { owner: 'o1' } },
  });
  assert.equal(fields.get('line_items[1][price]'), 'price_trial');
  assert.equal(fields.get('subscription_data[metadata][owner]'), 'o1');
  assert.equal(
    planChange({
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 's',
          customer: 'c',
          status: 'active',
          cancel_at_period_end: true,
          items: { data: [{ current_period_end: 5 }] },
        },
      },
    }).state.ends,
    5,
  );
  assert.equal(planChange({ type: 'invoice.paid' }), null);
});

test('deleting an account cancels the plan, revokes Google, and erases the owner everywhere', async () => {
  const h = hosted();
  await signedUp(h);
  const id = h.directory.ownerOfName('sam');
  h.owner(id).billing({ status: 'trialing', subscription: 'sub_1', customer: 'cus_1' });
  const cancelled = [],
    revoked = [];
  h.billing.cancel = async (s) => cancelled.push(s);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    revoked.push([String(url), String(options.body)]);
    return new Response('{}', { status: 200 });
  };
  try {
    const wrong = await h.call('/delete', { method: 'POST', body: { confirm: 'nope' } });
    assert.equal(wrong.status, 303);
    assert.ok(h.owner(id).describe());
    const done = await h.call('/delete', { method: 'POST', body: { confirm: 'sam' } });
    assert.equal(done.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(cancelled, ['sub_1']);
  assert.match(revoked[0][0], /oauth2\.googleapis\.com\/revoke/);
  assert.match(revoked[0][1], /refresh-1/);
  assert.equal(h.directory.ownerOfName('sam'), null);
  assert.equal(h.directory.ownerOfSubject(person.subject), null);
  assert.equal(h.owner(id).describe(), null);
});

test('Resend mail comes from the service, answers to the owner and carries the invitation', () => {
  const mail = new ResendMail({
    apiKey: 're',
    from: 'tim@askforatime.test',
    brand: new Branding({ OWNER_NAME: 'Sam', POLICY_JSON: '{}' }),
    destination: 'sam@example.test',
  });
  const row = {
    id: 'b1',
    revision: 1,
    guest,
    start: monday,
    minutes: 30,
    meet: 'https://meet.google.com/abc-defg-hij',
    guest_zone: 'UTC',
  };
  const body = mail.message(
    row,
    'confirmed',
    { iCalUID: 'uid-1', updated: new Date(monday).toISOString() },
    'https://sam.askforatime.test/manage/x',
  );
  assert.equal(body.from, 'Sam via Ask for a time <tim@askforatime.test>');
  assert.deepEqual(body.to, [guest]);
  assert.equal(body.reply_to, 'sam@example.test');
  assert.match(body.html, /src="https:\/\/sam\.askforatime\.test\/mail\/confirmed\.gif"/);
  assert.match(body.text, /You’re booked!/);
  assert.equal(body.attachments[0].filename, 'invitation.ics');
  assert.match(atob(body.attachments[0].content), /ORGANIZER:mailto:sam@example\.test/);
  assert.equal(
    mail.message(row, 'reminder', null, 'https://sam.askforatime.test/manage/x').attachments,
    undefined,
  );
});

test('the session cookie names its owner only while its signature and date hold', async () => {
  let now = monday;
  const s = new Sessions(KEY, () => now);
  const cookie = (await s.cookie('o1')).split(';')[0];
  const req = (c) => new Request(APP, { headers: { Cookie: c } });
  assert.equal(await s.owner(req(cookie)), 'o1');
  assert.equal(await s.owner(req(cookie.replace('o1.', 'o2.'))), null);
  now += 31 * 86400000;
  assert.equal(await s.owner(req(cookie)), null);
});

test('Google always asks which account to use, then for the calendar', async () => {
  const google = new GoogleSignIn({
    clientId: 'client',
    clientSecret: 'secret',
    redirect: APP + '/auth/google',
  });
  const { url } = await google.start();
  assert.equal(new URL(url).searchParams.get('prompt'), 'select_account consent');
});

/** Signs a phone in the way the app does: start, Google, and the code traded for a key. */
async function phoneSignIn(h, verifier = 'v'.repeat(43), device = 'Sam’s iPhone') {
  const challenge = await digest(verifier);
  await h.call('/app/signin?device=' + encodeURIComponent(device) + '&challenge=' + challenge);
  const back = await h.call('/auth/google?state=st&code=ok');
  const location = back.headers.get('Location') ?? '';
  const code = location.startsWith('askforatime://signed-in?code=')
    ? decodeURIComponent(location.split('code=')[1])
    : null;
  return { back, code, verifier };
}

test('a phone signs in with Google and trades its one-time code for a device key, once', async () => {
  const h = hosted();
  await signedUp(h);
  const { back, code, verifier } = await phoneSignIn(h);
  assert.equal(back.status, 303);
  assert.ok(code, 'the app gets a code at its own address');
  assert.equal(
    (await h.api('/app/token', { body: { code, verifier: 'w'.repeat(43) } })).status,
    401,
  );
  const first = await h.api('/app/token', { body: { code, verifier } });
  assert.equal(first.status, 200);
  assert.match(first.body.device_key, /^d1\./);
  assert.equal(first.body.link, 'https://sam.askforatime.test');
  assert.equal(first.body.devices[0].name, 'Sam’s iPhone');
  assert.equal(JSON.stringify(first.body).includes('ownerToken'), false);
  assert.equal((await h.api('/app/token', { body: { code, verifier } })).status, 409);
});

test('a Google account with no link is sent to the web, not back to the app', async () => {
  const h = hosted();
  const { back, code } = await phoneSignIn(h);
  assert.equal(code, null);
  assert.match(back.text, /Get your link first/);
  assert.equal(await h.directory.ownerOfSubject(person.subject), null);
});

test('an expired sign-in code or a bad challenge signs nobody in', async () => {
  let now = monday;
  const codes = new AppCodes(KEY, () => now);
  const challenge = await digest('x'.repeat(43));
  const code = await codes.issue('o'.repeat(22), 'Phone', challenge);
  assert.ok(await codes.redeem(code, 'x'.repeat(43)));
  now += 6 * 60000;
  assert.equal(await codes.redeem(code, 'x'.repeat(43)), null);
  assert.equal(await codes.redeem(code.replace(/.$/, 'A'), 'x'.repeat(43)), null);
  const h = hosted();
  assert.equal((await h.call('/app/signin?challenge=short')).status, 400);
});

test('a signed-in phone reads and changes the same hours the web page does, and can sign out', async () => {
  const h = hosted();
  await signedUp(h);
  const { code, verifier } = await phoneSignIn(h);
  const key = (await h.api('/app/token', { body: { code, verifier } })).body.device_key;
  assert.equal((await h.api('/app/me')).status, 401);
  const me = await h.api('/app/me', { key });
  assert.deepEqual(me.body.settings, DEFAULT_SETTINGS);
  assert.equal(me.body.devices[0].this_device, true);
  const hours = {
    zone: 'Europe/Paris',
    days: ['mon'],
    start: '08:00',
    end: '12:00',
    lengths: [60],
  };
  const changed = await h.api('/app/settings', { key, body: { ...hours, display_name: 'Sam L' } });
  assert.deepEqual(changed.body.settings, hours);
  const id = await h.directory.ownerOfName('sam');
  assert.equal(h.owner(id).record.displayName, 'Sam L');
  assert.match((await h.call('/')).text, /Europe\/Paris/, 'the web page shows what the phone set');
  const bad = await h.api('/app/settings', { key, body: { ...hours, end: '07:00' } });
  assert.equal(bad.status, 422);
  assert.equal((await h.api('/app/pause', { key, body: { paused: true } })).body.paused, true);
  assert.equal((await h.api('/app/signout', { key, body: {} })).status, 200);
  assert.equal((await h.api('/app/me', { key })).status, 401);
});

test("a device key opens the owner's link as the owner key does, until it is signed out", async () => {
  const h = hosted();
  await signedUp(h);
  const { code, verifier } = await phoneSignIn(h);
  const { device_key: key, device_id } = (await h.api('/app/token', { body: { code, verifier } }))
    .body;
  const owner = h.owner(await h.directory.ownerOfName('sam'));
  const ask = (auth) =>
    owner.asOwner(
      new Request('https://sam.askforatime.test/api/v1/bookings.list', {
        headers: { Authorization: auth },
      }),
    );
  assert.equal(
    (await ask('Bearer ' + key)).headers.get('Authorization'),
    'Bearer ' + owner.record.ownerToken,
  );
  const forged = key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A');
  assert.equal((await ask('Bearer ' + forged)).headers.get('Authorization'), 'Bearer ' + forged);
  owner.removeDevice(device_id);
  assert.equal((await ask('Bearer ' + key)).headers.get('Authorization'), 'Bearer ' + key);
});

test('the phone apps’ fixtures have the shape the account host really answers with', async () => {
  const { readFile } = await import('node:fs/promises');
  const fixture = async (name) =>
    JSON.parse(await readFile(new URL('../apps/contract/' + name, import.meta.url), 'utf8'));
  const shape = (value) =>
    Array.isArray(value)
      ? value.length
        ? [shape(value[0])]
        : []
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .filter((k) => !['renews', 'ends'].includes(k))
              .sort()
              .map((k) => [k, shape(value[k])]),
          )
        : typeof value;
  const h = hosted();
  await signedUp(h);
  const { code, verifier } = await phoneSignIn(h);
  const token = await h.api('/app/token', { body: { code, verifier } });
  assert.deepEqual(shape(token.body), shape(await fixture('app-token.json')));
  const me = await h.api('/app/me', { key: token.body.device_key });
  assert.deepEqual(shape(me.body), shape(await fixture('app-me.json')));
  const refused = await h.api('/app/me');
  assert.deepEqual(refused.body, await fixture('app-error.json'));
});
