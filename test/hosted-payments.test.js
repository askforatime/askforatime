import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeProvider, monday, store } from './support.js';
import { Branding } from '../src/core/branding.js';
import { Providers } from '../src/core/providers.js';
import { StripePayments } from '../src/core/providers/stripe.js';
import { Console } from '../src/hosted/console.js';
import { Directory } from '../src/hosted/directory.js';
import { HostedOwner, policyOf, DEFAULT_SETTINGS } from '../src/hosted/owner.js';
import { Payouts, checkPrices } from '../src/hosted/payouts.js';
import { Sessions } from '../src/hosted/session.js';

const env = {
  HOSTED_KEY: btoa('h'.repeat(32)),
  HOSTED_DOMAIN: 'askforatime.test',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'tim@askforatime.test',
  STRIPE_CONNECT_KEY: 'rk_platform',
};
const APP = 'https://my.askforatime.test';

/** One signed-in owner with a plan, and Stripe answering through `fetch`. */
async function signedIn(t, { connect = true } = {}) {
  const calls = [],
    stripe = { status: 'restricted', down: false, page: 'open' },
    real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async (address, { method, headers, body }) => {
    const url = new URL(address);
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({});
    assert.equal(url.hostname, 'api.stripe.com');
    calls.push({ method, path: url.pathname, query: url.search, headers, body });
    if (stripe.down) return Response.json({ error: {} }, { status: 500 });
    if (url.pathname === '/v2/core/account_links')
      return Response.json({ url: 'https://accounts.stripe.com/r/acct_1#alu_' + calls.length });
    if (url.pathname.startsWith('/v2/core/accounts'))
      return Response.json({
        id: 'acct_1',
        configuration: { merchant: { capabilities: { card_payments: { status: stripe.status } } } },
      });
    if (url.pathname === '/v1/refunds') return Response.json({ id: 're_1', status: 'succeeded' });
    if (url.pathname === '/v1/checkout/sessions') {
      const fields = new URLSearchParams(body);
      stripe.session = {
        id: 'cs_1',
        url: 'https://checkout.stripe.com/c/pay/cs_1',
        client_reference_id: fields.get('client_reference_id'),
        currency: fields.get('line_items[0][price_data][currency]'),
        amount_total: Number(fields.get('line_items[0][price_data][unit_amount]')),
        payment_intent: 'pi_1',
        payment_status: 'paid',
      };
    }
    if (url.pathname.endsWith('/expire')) stripe.page = 'expired';
    return Response.json({ ...stripe.session, status: stripe.page });
  };
  const clock = () => monday,
    { provider, sent } = fakeProvider(),
    taker = new StripePayments('rk_platform', new Branding({ OWNER_NAME: 'Sam' }), 'acct_1');
  Object.assign(provider, {
    openPayment: (row, manage) => taker.open(row, manage),
    payment: (row) => taker.read(row),
    closePayment: (row) => taker.close(row),
    refundPayment: (row) => taker.refund(row),
  });
  const storage = store();
  storage.deleteAll = async () => {
    storage.erased = true;
  };
  const owner = new HostedOwner(storage, env, { provider, clock }),
    directory = new Directory(store().sql),
    sessions = new Sessions(env.HOSTED_KEY, clock);
  await owner.signIn({
    id: 'o1',
    name: 'sam',
    email: 'sam@example.test',
    subject: 'sub',
    displayName: 'Sam',
    refresh: 'r',
  });
  owner.billing({ status: 'active' });
  directory.claim('sam', 'o1');
  const app = new Console({
    origin: APP,
    linkDomain: env.HOSTED_DOMAIN,
    directory,
    owner: () => owner,
    billing: { periods: ['year'] },
    payouts: connect && new Payouts({ key: 'rk_platform', origin: APP }),
    sessions,
  });
  const cookie = (await sessions.cookie('o1')).split(';')[0];
  const call = async (path, body) => {
    const response = await app.fetch(
      new Request(APP + path, {
        method: body ? 'POST' : 'GET',
        headers: { Cookie: cookie, ...(body && { Origin: APP }) },
        body: body && new URLSearchParams(body),
      }),
    );
    return {
      status: response.status,
      text: await response.text(),
      to: response.headers.get('Location'),
      policy: response.headers.get('Content-Security-Policy'),
    };
  };
  const charge = async (price = '150') => {
    stripe.status = 'active';
    await call('/payments/connect', {});
    await call('/');
    return call('/payments/prices', { currency: 'USD', notice: '1440', 'price-30': price });
  };
  /** A guest takes a time on the link's own page, and is sent on to pay. */
  const book = async () => {
    const link = 'https://sam.askforatime.test',
      { engine } = await owner.app(),
      { slots, offer } = await engine.slots(engine.types.bySlug('30min'), { week: 1 });
    return owner.fetch(
      new Request(link + '/30min', {
        method: 'POST',
        headers: { Origin: link },
        body: new URLSearchParams({
          action: 'book',
          email: 'dana@example.test',
          start: slots[0],
          offer,
        }),
      }),
    );
  };
  return { owner, call, calls, stripe, charge, book, sent, storage };
}

test('an owner connects their own Stripe account, once, and finishes on Stripe’s page', async (t) => {
  const h = await signedIn(t);
  assert.match((await h.call('/')).text, /Connect Stripe/);
  const away = await h.call('/payments/connect', {});
  assert.match(away.to, /^https:\/\/accounts\.stripe\.com\//);
  const [made, page] = h.calls;
  assert.equal(made.headers['Idempotency-Key'], 'account.o1');
  assert.match(made.headers['Stripe-Version'], /^2026-/);
  const account = JSON.parse(made.body);
  assert.equal(account.dashboard, 'full');
  assert.deepEqual(account.defaults.responsibilities, {
    fees_collector: 'stripe',
    losses_collector: 'stripe',
  });
  assert.equal(JSON.parse(page.body).account, 'acct_1');
  // Back before Stripe is satisfied: the way to finish, and no prices yet.
  const waiting = await h.call('/');
  assert.match(waiting.text, /Continue with Stripe/);
  assert.match(waiting.policy, /form-action [^;]*https:\/\/accounts\.stripe\.com/);
  assert.doesNotMatch(waiting.text, /price-30/);
  await h.call('/payments/prices', { currency: 'USD', notice: '1440', 'price-30': '150' });
  assert.equal(h.owner.record.prices, undefined, 'no price before the money has somewhere to go');
  // An expired Stripe page comes back here for a new one, in the same account.
  assert.match((await h.call('/payments/connect')).to, /accounts\.stripe\.com/);
  assert.equal(h.calls.filter((c) => c.path === '/v2/core/accounts').length, 1);
  h.stripe.status = 'active';
  assert.match((await h.call('/')).text, /name="price-30"/);
  assert.equal(h.owner.record.payments.ready, true);
});

test('a link someone sent never makes a Stripe account, and without a platform key nothing shows', async (t) => {
  const h = await signedIn(t);
  assert.equal((await h.call('/payments/connect')).to, '/#payments');
  assert.equal(h.calls.length, 0);
  const off = await signedIn(t, { connect: false });
  assert.doesNotMatch((await off.call('/')).text, /Getting paid/);
  assert.equal((await off.call('/payments/connect', {})).to, '/');
  assert.equal(off.calls.length, 0);
});

test('a price set on the account page is what guests pay, into the owner’s account', async (t) => {
  const h = await signedIn(t);
  assert.equal((await h.charge()).to, '/#payments');
  const settings = await h.owner.settings();
  assert.equal(settings.STRIPE_SECRET_KEY, 'rk_platform');
  assert.equal(settings.STRIPE_ACCOUNT, 'acct_1');
  const providers = new Providers(settings, store().sql, {});
  assert.equal(providers.payments.account, 'acct_1', 'the real provider gets the account too');
  const sent = await h.book();
  assert.equal(sent.headers.get('Location'), 'https://checkout.stripe.com/c/pay/cs_1');
  const opened = h.calls.find((c) => c.path === '/v1/checkout/sessions');
  assert.equal(opened.headers['Stripe-Account'], 'acct_1');
  assert.equal(opened.headers.Authorization, 'Bearer rk_platform');
  const fields = new URLSearchParams(opened.body);
  assert.equal(fields.get('line_items[0][price_data][unit_amount]'), '15000');
  assert.doesNotMatch(opened.body, /application_fee/, 'we take no cut');
});

test('when Stripe stops an account, the page says so and the meeting never turns free', async (t) => {
  const h = await signedIn(t);
  await h.charge();
  h.stripe.status = 'restricted';
  assert.match((await h.call('/')).text, /Guests can’t pay for your meetings until it is/);
  assert.match((await h.owner.settings()).POLICY_JSON, /150 USD/);
  // Stripe being down is not news about the account.
  h.stripe.status = 'active';
  await h.call('/');
  h.stripe.down = true;
  assert.match((await h.call('/')).text, /name="price-30"/);
});

test('prices are checked, and an empty one is free again', async (t) => {
  assert.deepEqual(
    checkPrices({ currency: 'EUR', notice: '60', amounts: { 30: ' 99.50 ', 60: '' } }),
    { currency: 'EUR', notice: 60, amounts: { 30: '99.50' } },
  );
  for (const bad of ['0.10', '-5', '1e3', 'free', '1.234', '$20'])
    assert.ok(checkPrices({ currency: 'USD', notice: '0', amounts: { 30: bad } }).problem, bad);
  assert.ok(checkPrices({ currency: 'XXX', notice: '0', amounts: {} }).problem);
  assert.ok(checkPrices({ currency: 'USD', notice: '7', amounts: {} }).problem);
  const type = policyOf(DEFAULT_SETTINGS, { currency: 'USD', notice: 60, amounts: { 30: '20' } })
    .event_types['30min'];
  assert.equal(type.price, '20 USD');
  assert.equal(type.refund_notice_minutes, 60);
  const h = await signedIn(t);
  await h.charge();
  assert.equal((await h.charge('<b>')).status, 400);
  assert.doesNotMatch((await h.charge('<b>')).text, /<b>/);
  assert.equal(h.owner.record.prices.amounts[30], '150', 'a bad price changes nothing');
  await h.charge('');
  assert.doesNotMatch((await h.owner.settings()).POLICY_JSON, /price/);
  assert.equal((await h.owner.settings()).STRIPE_ACCOUNT, 'acct_1', 'refunds still work');
});

test('the shared assistant address leaves out meetings with a price', async (t) => {
  const h = await signedIn(t);
  h.owner.update({ settings: { ...h.owner.record.settings, lengths: [30, 60] } });
  await h.charge();
  const about = (await h.owner.ask('service.describe', {})).result;
  assert.deepEqual(
    about.event_types.map((type) => type.name),
    ['60min'],
  );
  for (const name of ['availability.list', 'bookings.create'])
    assert.equal((await h.owner.ask(name, { event_type: '30min' })).refusal.status, 403, name);
  assert.ok((await h.owner.ask('availability.list', { event_type: '60min' })).result.slots);
});

test('deleting an account closes open payments first, and waits while Stripe is down', async (t) => {
  const h = await signedIn(t);
  await h.charge();
  await h.book();
  h.stripe.down = true;
  const stuck = await h.call('/delete', { confirm: 'sam' });
  assert.equal(stuck.status, 503);
  assert.match(stuck.text, /Nothing was deleted/);
  assert.equal(h.storage.erased, undefined);
  assert.equal(h.owner.record.paused, true);
  h.stripe.down = false;
  assert.match((await h.call('/delete', { confirm: 'sam' })).text, /Account deleted/);
  assert.equal(h.stripe.page, 'expired', 'nobody can pay for a meeting that is gone');
  assert.equal(h.storage.erased, true);
});

test('a guest who paid as the account was being deleted gets the money back', async (t) => {
  const h = await signedIn(t);
  await h.charge();
  await h.book();
  h.stripe.page = 'complete';
  await h.call('/delete', { confirm: 'sam' });
  const refund = h.calls.find((c) => c.path === '/v1/refunds');
  assert.equal(refund.headers['Stripe-Account'], 'acct_1');
  assert.match(refund.body, /payment_intent=pi_1/);
  assert.equal(h.storage.erased, true);
});
