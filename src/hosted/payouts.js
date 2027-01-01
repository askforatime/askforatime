import { Price } from '../core/price.js';
import { request } from '../core/providers/remote.js';
import { markup } from '../surfaces/html.js';

const ACCOUNTS = 'https://api.stripe.com/v2/core/accounts';
const LINKS = 'https://api.stripe.com/v2/core/account_links';
const VERSION = '2026-12-16.endive';

/**
 * Connects an owner's own Stripe account, so their guests' payments go straight to them. The
 * owner is the seller: they pay Stripe's fees, and refunds and disputes are theirs. We take no cut.
 *
 * `key` belongs to a second Stripe account of ours, a Connect platform. The account that sells our
 * own plans can't be one, because Managed Payments doesn't support Connect.
 */
export class Payouts {
  constructor({ key, origin }) {
    this.key = key;
    this.origin = origin;
  }
  call(url, body, headers = {}) {
    return request(url, {
      method: body ? 'POST' : 'GET',
      token: this.key,
      headers: { 'Stripe-Version': VERSION, ...headers },
      body,
    });
  }
  /**
   * Makes the owner's Stripe account and returns its id. They fill it in on Stripe's own pages,
   * where someone who already uses Stripe can reuse their details. The country is theirs to pick
   * there, and Stripe then asks for card payments by itself.
   */
  async create({ id, email, displayName }) {
    const account = await this.call(
      ACCOUNTS,
      {
        contact_email: email,
        display_name: displayName,
        dashboard: 'full',
        configuration: { merchant: {} },
        defaults: {
          responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
        },
        metadata: { owner: id },
      },
      // A repeat after a lost answer gets the same account, never a second one.
      { 'Idempotency-Key': 'account.' + id },
    );
    if (!/^acct_\w+$/.test(account?.id ?? '')) throw Error('Missing Stripe account');
    return account.id;
  }
  /** Stripe's page for what it still needs from the owner. It opens once, within minutes. */
  async page(account) {
    const { url } = await this.call(LINKS, {
      account,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          collection_options: { fields: 'eventually_due' },
          return_url: this.origin + '/#payments',
          refresh_url: this.origin + '/payments/connect',
        },
      },
    });
    if (!url?.startsWith('https://')) throw Error('Missing Stripe page');
    return url;
  }
  /** Whether Stripe lets the account take card payments now. */
  async ready(account) {
    const found = await this.call(
      ACCOUNTS + '/' + encodeURIComponent(account) + '?include[0]=configuration.merchant',
    );
    return found.configuration?.merchant?.capabilities?.card_payments?.status === 'active';
  }
}

/** The refund terms an owner can pick, in minutes before the meeting. */
const NOTICES = {
  0: 'until it starts',
  60: '1 hour',
  720: '12 hours',
  1440: '24 hours',
  2880: '2 days',
  10080: '7 days',
};

/**
 * Checks prices sent from the account page and returns them in their stored form:
 * `{ currency, notice, amounts: { 30: '150' } }`. A length left empty is free. Returns
 * `{ problem }` with what to tell the owner when one can't be charged.
 */
export function checkPrices({ currency, notice, amounts }) {
  if (!Price.CURRENCIES.includes(currency) || !Object.hasOwn(NOTICES, notice))
    return { problem: 'Pick a currency and when guests can still get a refund.' };
  const kept = {};
  for (const [length, text] of Object.entries(amounts)) {
    const amount = String(text ?? '').trim();
    if (!amount) continue;
    try {
      Price.read(amount + ' ' + currency);
    } catch {
      return {
        problem:
          '“' +
          amount.slice(0, 20) +
          '” can’t be charged in ' +
          currency +
          '. Use a plain number, such as 150 or 99.50, or leave it empty for free.',
      };
    }
    kept[length] = amount;
  }
  return { currency, notice: Number(notice), amounts: kept };
}

/** What a meeting of this length costs, as event type settings. Nothing when it is free. */
export const priceOf = (prices, length) =>
  prices?.amounts[length]
    ? {
        price: prices.amounts[length] + ' ' + prices.currency,
        refund_notice_minutes: prices.notice,
      }
    : {};

const options = (values, chosen) =>
  values.map(
    ([value, label]) =>
      markup`<option value="${value}"${String(value) === String(chosen) ? markup` selected` : ''}>${label}</option>`,
  );

/** "Getting paid" on the account page: connect Stripe, finish there, or set prices. */
export function paymentsSection({ account, ready }, prices, lengths) {
  const connect = (label, quiet) =>
    markup`<form method="post" action="/payments/connect"><button${quiet && markup` class="quiet"`}>${label}</button></form>`;
  const charging = lengths.some((length) => prices?.amounts[length]);
  const title = markup`<h2 id="payments">Getting paid</h2>`;
  if (!account)
    return markup`${title}<p>Want guests to pay before a meeting is booked? Connect Stripe and set your price. The money goes straight to you, and I take no cut.</p>${connect('Connect Stripe', true)}<p class="fine">Stripe charges you its own fee on each payment.</p>`;
  if (!ready)
    return markup`${title}<p><strong>Stripe isn’t ready to take payments for you yet.</strong> ${
      charging
        ? 'Guests can’t pay for your meetings until it is.'
        : 'It may need more details, or be checking the ones you gave.'
    }</p>${connect('Continue with Stripe')}`;
  const { currency = 'USD', notice = 1440, amounts = {} } = prices ?? {};
  return markup`${title}<p>${
    charging
      ? 'Guests pay before a meeting is booked. The money goes to your Stripe account.'
      : 'Stripe is connected. Set a price, and guests pay before the meeting is booked.'
  }</p><form method="post" action="/payments/prices"><div class="row">${lengths.map(
    (length) =>
      markup`<label>${length} minutes <input name="price-${length}" value="${amounts[length] ?? ''}" inputmode="decimal" autocomplete="off" placeholder="Free" maxlength="10"></label>`,
  )}</div><label>Currency <select name="currency">${options(
    Price.CURRENCIES.map((c) => [c, c]),
    currency,
  )}</select></label><label>Full refund if the guest cancels <select name="notice">${options(
    Object.entries(NOTICES).map(([minutes, label]) => [
      minutes,
      minutes === '0' ? label : label + ' before',
    ]),
    notice,
  )}</select></label><p class="fine">If you cancel, they always get a full refund.</p><button>Save my prices</button></form><p><a href="https://dashboard.stripe.com/">See your payments in Stripe</a></p>`;
}
