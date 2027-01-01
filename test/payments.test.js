import test from 'node:test';
import assert from 'node:assert/strict';
import { Branding } from '../src/core/branding.js';
import { Providers } from '../src/core/providers.js';
import { drawMail } from '../src/core/providers/mail.js';
import { StripePayments } from '../src/core/providers/stripe.js';
import { Price, noticeText } from '../src/core/price.js';
import { DAY, MIN } from '../src/core/schedule.js';
import { bookingCard, pickerCard } from '../src/surfaces/chat/cards.js';
import { fixture, guest, origin, policy } from './support.js';

const HOUR = 60 * MIN;
const { owner_zone, ...defaults } = policy;
const policies = (bookings, call = {}) => ({
  owner_zone,
  defaults,
  event_types: {
    call: { minutes: 30, title: 'Advice call', price: '150 USD', ...call },
    chat: { minutes: 30, title: 'Quick chat' },
  },
  bookings,
});

/** Stripe, as far as a paid booking needs it. The real adapter talks to it through `fetch`. */
function stripe(t, now) {
  const pages = new Map(),
    refunds = [],
    calls = [],
    state = { pages, refunds, calls, down: false, refuseRefunds: false };
  const json = (body, status = 200) => Response.json(body, { status });
  const failure = (code, status = 400) => json({ error: { code } }, status);
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async (address, { method, headers, body }) => {
    const { hostname, pathname } = new URL(address);
    assert.equal(hostname, 'api.stripe.com');
    assert.equal(headers.Authorization, 'Bearer rk_test');
    const fields = new URLSearchParams(body),
      [, id, action] = /\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(pathname) ?? [];
    calls.push(method + ' ' + pathname);
    if (state.down) return failure('api_error', 500);
    for (const page of pages.values())
      if (page.status === 'open' && page.expires_at * 1000 <= now()) page.status = 'expired';
    if (pathname === '/v1/checkout/sessions') {
      const key = headers['Idempotency-Key'],
        known = [...pages.values()].find((page) => page.key === key);
      if (known) return json(known);
      const expires_at = Number(fields.get('expires_at'));
      if (expires_at * 1000 < now() + 30 * MIN || expires_at * 1000 > now() + DAY)
        return failure('parameter_invalid');
      const page = {
        key,
        id: 'cs_' + (pages.size + 1),
        url: 'https://checkout.stripe.com/c/pay/cs_' + (pages.size + 1),
        status: 'open',
        payment_status: 'unpaid',
        expires_at,
        client_reference_id: fields.get('client_reference_id'),
        currency: fields.get('line_items[0][price_data][currency]'),
        amount_total: Number(fields.get('line_items[0][price_data][unit_amount]')),
        fields: Object.fromEntries(fields),
      };
      pages.set(page.id, page);
      return json(page);
    }
    if (pathname === '/v1/refunds') {
      if (state.refuseRefunds) return failure('balance_insufficient');
      if (refunds.includes(fields.get('payment_intent'))) return failure('charge_already_refunded');
      refunds.push(fields.get('payment_intent'));
      return json({ id: 're_1', status: 'succeeded' });
    }
    const page = pages.get(id);
    if (action) {
      if (page.status !== 'open') return failure('resource_invalid');
      page.status = 'expired';
    }
    return json(page);
  };
  state.pay = (page = [...pages.values()].at(-1)) =>
    Object.assign(page, {
      status: 'complete',
      payment_status: 'paid',
      payment_intent: 'pi_' + page.id,
    });
  return state;
}

function paid(t, { bookings, call } = {}) {
  const f = fixture({ policies: policies(bookings, call) }),
    taker = new StripePayments('rk_test', new Branding({ OWNER_NAME: 'Sam' })),
    money = stripe(t, f.now);
  Object.assign(f.app.engine.provider, {
    openPayment: (row, manage) => taker.open(row, manage),
    payment: (row) => taker.read(row),
    closePayment: (row) => taker.close(row),
    refundPayment: (row) => taker.refund(row),
  });
  /** Lets time pass with the alarm going off every minute, as it may in a Durable Object. */
  const pass = async (length) => {
    for (const end = f.now() + length; f.now() < end;) {
      f.advance(Math.min(MIN, end - f.now()));
      await f.app.alarm();
    }
  };
  const list = (input) => f.api('availability.list', { event_type: 'call', ...input });
  const ask = async (extra = {}) => {
    const { data } = await list();
    return f.api('bookings.create', {
      event_type: 'call',
      start: data.slots.at(-1).start,
      offer: data.offer,
      guest_email: guest,
      ...extra,
    });
  };
  const onWeb = async () => {
    const { data } = await list({ week: 1 });
    return f.form('/call', {
      action: 'book',
      email: guest,
      start: Date.parse(data.slots.at(-1).start),
      offer: data.offer,
    });
  };
  const row = () => f.app.row(f.app.rows('SELECT id FROM bookings')[0].id);
  const manage = async () => '/manage/' + (await f.app.engine.token(row().id));
  const book = async () => {
    await onWeb();
    money.pay();
    await f.call(await manage());
    assert.equal(row().state, 'confirmed');
  };
  return { f, money, pass, list, ask, onWeb, row, manage, book };
}

test('someone on the web goes straight to Stripe, and the meeting is booked once they pay', async (t) => {
  const { f, money, onWeb, row, manage } = paid(t);
  const page = await f.call('/call');
  assert.match(page.data, /Book a meeting · 30 minutes · \$150/);
  assert.match(page.data, /Pay \$150 and book/);
  assert.match(page.data, /Cancel at least 24 hours before the meeting for a full refund/);
  assert.match(
    page.headers.get('Content-Security-Policy'),
    /form-action 'self' https:\/\/checkout\.stripe\.com;/,
  );

  const sent = await onWeb();
  assert.equal(sent.status, 303);
  assert.equal(sent.headers.get('Location'), 'https://checkout.stripe.com/c/pay/cs_1');
  const { fields } = money.pages.get('cs_1');
  assert.equal(fields['line_items[0][price_data][unit_amount]'], '15000');
  assert.equal(fields.customer_email, guest);
  assert.equal(fields.success_url, origin + (await manage()));
  assert.equal(f.events.size, 0, 'nothing is on the calendar before the money is');
  assert.deepEqual(f.sent, [], 'someone who is paying right now needs no mail');
  assert.match((await f.call(await manage())).data, /Pay \$150 and book/);

  money.pay();
  const back = await f.call(await manage());
  assert.match(back.data, /You&#39;re booked!/);
  assert.match(back.data, /You paid \$150\. Cancel by .+ for a full refund/);
  assert.equal(f.events.size, 1);
  assert.equal(row().payment, 'paid');
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['confirmed'],
  );
});

test('an assistant learns the price and can hold the time, but only the guest gets the payment page', async (t) => {
  const { f, money, list, ask, manage } = paid(t);
  const described = (await f.api('service.describe')).data;
  assert.equal(described.event_types[0].price, '$150');
  assert.match(described.event_types[0].refunds, /24 hours/);
  assert.equal(described.event_types[1].price, undefined);
  assert.equal((await list()).data.price, '$150');

  const { data } = await ask({ agent: 'Dana’s assistant' });
  assert.equal(data.status, 'awaiting_confirmation');
  assert.deepEqual(
    { ...data.payment, refundable_until: undefined },
    {
      status: 'due',
      price: '$150',
      amount: 15000,
      currency: 'USD',
      refundable_until: undefined,
    },
  );
  assert.doesNotMatch(JSON.stringify(data), /stripe/i);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['confirm'],
  );
  for (const name of ['bookings.pay', 'bookings.confirm'])
    assert.equal(
      (await f.call('/api/v1/' + name, { method: 'POST', body: { booking: data.booking } })).status,
      404,
    );
  assert.equal((await f.form(await manage(), { action: 'confirm' })).status, 409);
  assert.equal(f.events.size, 0, 'agreeing is not paying');

  const page = await f.call(await manage());
  assert.match(page.data, /Dana’s assistant/);
  const sent = await f.form(await manage(), { action: 'pay' });
  assert.match(sent.headers.get('Location'), /^https:\/\/checkout\.stripe\.com\//);
  money.pay();
  const read = (await f.api('bookings.get', { booking: data.booking })).data;
  assert.equal(read.status, 'confirmed');
  assert.equal(read.payment.status, 'paid');
});

test('a pass skips the confirmation email’s rule but not the price, and agents set to direct still pay', async (t) => {
  const { f, ask } = paid(t, { bookings: { agents: 'direct' } });
  const { pass } = (await f.api('passes.issue', { guest_email: guest }, f.ownerHeaders)).data;
  for (const extra of [{ pass }, {}])
    assert.equal((await ask(extra)).data.status, 'awaiting_confirmation');
  assert.equal(f.events.size, 0);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['confirm', 'confirm'],
    'the guest needs the link to pay',
  );
});

test('a guest who pays and closes the tab is still booked', async (t) => {
  const { f, money, pass, onWeb, row } = paid(t);
  await onWeb();
  money.pay();
  await pass(3 * MIN);
  assert.equal(row().state, 'confirmed');
  assert.equal(f.events.size, 1);
});

test('a time nobody pays for opens up again, and its payment page closes with it', async (t) => {
  const { f, money, pass, list, onWeb, row } = paid(t);
  await onWeb();
  const start = new Date(row().start).toISOString(),
    open = async () => (await list({ week: 1 })).data.slots.map((s) => s.start).includes(start);
  assert.equal(await open(), false);
  await pass(36 * MIN);
  assert.equal(row().state, 'expired');
  assert.equal(money.pages.get('cs_1').status, 'expired');
  assert.equal(await open(), true);
  const quiet = money.calls.length;
  await pass(HOUR);
  assert.equal(money.calls.length, quiet, 'Stripe is not asked about it again');
});

test('opening the payment twice leads to one page, and leaving it unpaid can be taken back up', async (t) => {
  const { f, money, onWeb, manage } = paid(t);
  await onWeb();
  const again = await Promise.all(
    [1, 2].map(async () => f.form(await manage(), { action: 'pay' })),
  );
  for (const sent of again)
    assert.equal(sent.headers.get('Location'), 'https://checkout.stripe.com/c/pay/cs_1');
  assert.equal(money.pages.size, 1);
});

test('two first clicks at once ask Stripe for the same page', async (t) => {
  const { f, money, ask, manage } = paid(t);
  await ask();
  await Promise.all([1, 2].map(async () => f.form(await manage(), { action: 'pay' })));
  assert.equal(money.pages.size, 1);
});

test('paying late in the hold keeps the time for as long as the page is open', async (t) => {
  const { f, money, pass, ask, row, manage } = paid(t);
  await ask();
  await pass(119 * MIN);
  assert.equal((await f.form(await manage(), { action: 'pay' })).status, 303);
  await pass(20 * MIN);
  assert.equal(row().state, 'held');
  money.pay();
  await f.call(await manage());
  assert.equal(row().state, 'confirmed');
});

test('declining closes the payment page, and a payment that beat it is sent back', async (t) => {
  const { f, money, onWeb, row, manage } = paid(t);
  await onWeb();
  await f.form(await manage(), { action: 'cancel' });
  assert.equal(money.pages.get('cs_1').status, 'expired');
  assert.equal(row().state, 'cancelled');

  const late = paid(t);
  await late.onWeb();
  late.money.pay();
  await late.f.form(await late.manage(), { action: 'cancel' });
  assert.deepEqual(late.money.refunds, ['pi_cs_1']);
  assert.equal(late.f.events.size, 0);
  assert.deepEqual(
    late.f.sent.map((s) => s.kind),
    ['refunded'],
  );
});

test('a meeting too soon to be refunded says so before the guest pays', async (t) => {
  const { f, ask, manage } = paid(t);
  const { slots, offer } = (await f.api('availability.list', { event_type: 'call' })).data;
  await ask({ start: slots[0].start, offer });
  assert.match((await f.call(await manage())).data, /too soon for a refund if you cancel/);
});

test('nobody is sent to pay for a time that is already taken', async (t) => {
  const { f, money, ask, row, manage } = paid(t);
  await ask();
  f.app.engine.provider.busy = async () => [[row().start, row().start + 30 * MIN]];
  const sent = await f.form(await manage(), { action: 'pay' });
  assert.equal(sent.headers.get('Location'), await manage());
  assert.equal(money.pages.size, 0);
  assert.match((await f.call(await manage())).data, /someone just took that time/);
});

test('a time taken while the guest was paying is refunded in full, and a mail says so', async (t) => {
  const { f, money, onWeb, row, manage } = paid(t);
  await onWeb();
  money.pay();
  f.app.engine.provider.busy = async () => [[row().start, row().start + 30 * MIN]];
  const page = await f.call(await manage());
  assert.match(page.data, /someone just took that time/);
  assert.match(page.data, /Your \$150 is on its way back/);
  assert.equal(row().state, 'conflict');
  assert.equal(row().payment, 'refunded');
  assert.deepEqual(money.refunds, ['pi_cs_1']);
  assert.deepEqual(
    f.sent.map((s) => s.kind),
    ['refunded'],
  );
});

test('cancelling in time refunds the guest, and cancelling late does not unless the owner does it', async (t) => {
  const early = paid(t);
  await early.book();
  await early.f.form(await early.manage(), { action: 'cancel' });
  assert.deepEqual(early.money.refunds, ['pi_cs_1']);
  assert.match((await early.f.call(await early.manage())).data, /\$150 is on its way back/);

  for (const [headers, refunds] of [
    [undefined, 0],
    ['owner', 1],
  ]) {
    const { f, money, book, row } = paid(t);
    await book();
    f.advance(row().start - f.now() - 23 * HOUR);
    const booking = await f.app.engine.token(row().id);
    const { data } = await f.api('bookings.cancel', { booking }, headers && f.ownerHeaders);
    assert.equal(data.status, 'cancelled');
    assert.equal(data.payment.status, refunds ? 'refunded' : 'paid');
    assert.equal(money.refunds.length, refunds);
  }
});

test('moving is free, and a late move does not bring the refund back', async (t) => {
  const { f, money, book, row } = paid(t);
  await book();
  f.advance(row().start - f.now() - 23 * HOUR);
  const booking = await f.app.engine.token(row().id);
  const { data } = await f.api('availability.list', { booking, week: 1 });
  assert.equal(data.price, undefined);
  const moved = await f.api('bookings.reschedule', {
    booking,
    start: data.slots.at(-1).start,
    offer: data.offer,
  });
  assert.equal(moved.data.status, 'confirmed');
  assert.equal(moved.data.payment.refundable_until, undefined);
  await f.api('bookings.cancel', { booking });
  assert.equal(money.refunds.length, 0);
  assert.equal(money.pages.size, 1);
});

test('a refund Stripe turns down is tried again until it goes through', async (t) => {
  const { f, money, pass, book, row, manage } = paid(t);
  await book();
  money.refuseRefunds = true;
  await f.form(await manage(), { action: 'cancel' });
  assert.equal(row().state, 'cancelled');
  assert.equal(row().payment, 'refunding');
  money.refuseRefunds = false;
  await pass(5 * MIN);
  assert.equal(row().payment, 'refunded');
  assert.equal(money.refunds.length, 1);
});

test('a refund the owner already made in Stripe counts as made', async (t) => {
  const { f, money, book, row, manage } = paid(t);
  await book();
  money.refunds.push('pi_cs_1');
  await f.form(await manage(), { action: 'cancel' });
  assert.equal(row().payment, 'refunded');
});

test('a calendar that fails does not keep the refund waiting', async (t) => {
  const { f, book, row, manage } = paid(t);
  await book();
  f.app.engine.provider.cancel = async () => {
    throw Error('Calendar down');
  };
  await f.form(await manage(), { action: 'cancel' });
  assert.equal(row().state, 'cancelling');
  assert.equal(row().payment, 'refunded');
});

test('while Stripe can’t be reached a time that may be paid for is never let go', async (t) => {
  const { f, money, pass, onWeb, row, manage } = paid(t);
  await onWeb();
  money.pay();
  money.down = true;
  await pass(2 * HOUR);
  assert.equal(row().state, 'held');
  money.down = false;
  await f.call(await manage());
  assert.equal(row().state, 'confirmed');
});

test('when Stripe is down at booking, the time is held and the guest can try again', async (t) => {
  const { f, money, onWeb, manage } = paid(t);
  money.down = true;
  assert.equal((await onWeb()).headers.get('Location'), await manage());
  money.down = false;
  const sent = await f.form(await manage(), { action: 'pay' });
  assert.match(sent.headers.get('Location'), /^https:\/\/checkout\.stripe\.com\//);
});

test('a payment that is not for this booking, or not for its price, books nothing', async (t) => {
  for (const wrong of [
    { amount_total: 100 },
    { currency: 'mxn' },
    { client_reference_id: 'other' },
    { payment_status: 'unpaid' },
  ]) {
    const { f, money, onWeb, row, manage } = paid(t);
    await onWeb();
    Object.assign(money.pay(), wrong);
    await f.call(await manage());
    assert.equal(row().state, 'held', JSON.stringify(wrong));
    assert.equal(f.events.size, 0);
  }
});

test('a booking keeps the price and the refund terms it was made with', async (t) => {
  const { f, book, row } = paid(t);
  await book();
  Object.assign(f.app.engine.types.get('call'), {
    price: new Price(99900, 'USD'),
    refundNotice: 0,
  });
  const booking = await f.app.engine.token(row().id);
  const { payment, start } = (await f.api('bookings.get', { booking })).data;
  assert.equal(payment.price, '$150');
  assert.equal(Date.parse(start) - Date.parse(payment.refundable_until), DAY);
});

test('observers hear that a paid booking is confirmed, since no operation brings that news', async (t) => {
  const { f, book } = paid(t);
  const heard = [];
  f.app.runner.observe(({ operation, result }) => heard.push([operation.name, result.status]));
  await book();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(heard.some(([name, status]) => name === 'bookings.confirm' && status === 'confirmed'));
});

test('a free meeting next to a paid one books as before', async (t) => {
  const { f, money, ask } = paid(t, { bookings: { agents: 'direct' } });
  const { data } = await f.api('availability.list', { event_type: 'chat' });
  const made = await ask({
    event_type: 'chat',
    start: data.slots[0].start,
    offer: data.offer,
  });
  assert.equal(made.data.status, 'confirmed');
  assert.equal(made.data.payment, undefined);
  assert.equal(money.calls.length, 0);
});

test('emails about a paid meeting say what it costs and what happens to the money', () => {
  const brand = new Branding({ OWNER_NAME: 'Sam' }),
    manage = origin + '/manage/private';
  const row = {
    id: 'c'.repeat(32),
    revision: 1,
    guest,
    start: Date.now() + 9 * DAY,
    minutes: 30,
    meet: 'https://meet.google.com/abc-defg-hij',
    guest_zone: 'America/New_York',
    agent: '',
    expires: Date.now() + DAY / 12,
    amount: 15000,
    currency: 'USD',
    refund_notice: 1440,
  };
  const say = (kind, payment) => drawMail({ ...row, payment }, kind, manage, brand);
  const expected = [
    ['confirm', 'due', /It costs \$150, and nothing is on the calendar until you pay/],
    ['confirmed', 'paid', /Your \$150 is paid\. Cancel at least 24 hours before/],
    ['cancelled', 'refunding', /Your \$150 is on its way back/],
    ['cancelled', 'paid', /too late for a refund/],
    ['refunded', 'refunding', /so your \$150 is on its way back/],
  ];
  for (const [kind, payment, words] of expected)
    for (const version of ['html', 'text']) assert.match(say(kind, payment)[version], words, kind);
  const soon = { ...row, payment: 'due', start: Date.now() + DAY / 2 };
  assert.match(drawMail(soon, 'confirm', manage, brand).text, /too soon for a refund/);
  assert.match(say('confirm', 'due').subject, /^Pay to confirm: /);
  assert.match(say('confirm', 'due').text, /Review and pay:/);
  assert.doesNotMatch(say('confirm', 'due').html, /stripe/i, 'the mail leads to our page');
  assert.doesNotMatch(drawMail(row, 'cancelled', manage, brand).text, /\$|refund/);
});

test('the cards in a chat say the price and never link to a payment', async (t) => {
  const { list, ask } = paid(t);
  const listed = (await list()).data,
    zone = 'America/Chicago';
  assert.match(pickerCard({ list: listed, zone }).card.text, /30 minutes · \$150 ·/);
  assert.match(pickerCard({ list: listed, zone }).card.text, /until you pay/);
  const card = bookingCard({ booking: (await ask()).data, zone, canCheck: true }).text;
  assert.match(card, /This meeting costs \$150/);
  assert.match(card, /I’ve paid/);
  assert.doesNotMatch(card, /href|stripe/i);
});

test('prices are read strictly, and written as people read them', () => {
  for (const [text, amount, shown] of [
    ['150 USD', 15000, '$150'],
    ['19.99 EUR', 1999, '€19.99'],
    ['5000 JPY', 5000, '¥5,000'],
    ['0.50 USD', 50, '$0.50'],
  ]) {
    const price = Price.read(text);
    assert.equal(price.amount, amount);
    assert.equal(price.text, shown);
  }
  for (const text of [
    '150',
    '$150',
    '150 usd',
    '0 USD',
    '0.10 USD',
    '50.5 JPY',
    '-5 USD',
    150,
    '1 XXX',
  ])
    assert.throws(() => Price.read(text), /Invalid price/, String(text));
  assert.deepEqual([90, 60, 1440, 2880].map(noticeText), [
    '90 minutes',
    '1 hour',
    '24 hours',
    '2 days',
  ]);
});

test('a price without a Stripe key stops the service from starting', () => {
  const env = {
    OWNER_CONFIG_JSON: JSON.stringify({
      destination: 'sam@example.test',
      google: [{ account: 'sam@example.test', calendars: [{ calendar_id: 'sam@example.test' }] }],
    }),
    OAUTH_CLIENTS_JSON: '{}',
    OAUTH_GRANTS_JSON: '{}',
    POLICY_JSON: JSON.stringify(policies()),
  };
  assert.throws(() => new Providers(env), /needs STRIPE_SECRET_KEY/);
  new Providers({ ...env, STRIPE_SECRET_KEY: 'rk_test' });
});
