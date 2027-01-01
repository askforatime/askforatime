import { request } from './remote.js';

export const STRIPE_API = 'https://api.stripe.com/v1';

/** Stripe's nested form fields, such as line_items[0][price], from a plain object. */
export function form(fields, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(fields)) {
    const name = prefix ? prefix + '[' + key + ']' : key;
    if (value === undefined) continue;
    if (value !== null && typeof value === 'object') form(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

/**
 * Takes the payment for a meeting on Stripe's own page, into the owner's own Stripe account, so
 * no card ever reaches the service. `key` can be a restricted one: it needs to write Checkout
 * Sessions and Refunds, and nothing else.
 *
 * `account` is for the hosted service, whose key belongs to a Connect platform: every call is then
 * made in the owner's connected account, so the payment is theirs and not the platform's.
 *
 * Only cards and the wallets that carry them, because those are paid or not at once. A bank
 * transfer can take days, and a held time can't wait for it.
 */
export class StripePayments {
  constructor(key, brand, account) {
    this.key = key;
    this.account = account;
    this.brand = brand;
  }
  call(path, fields, { method = 'POST', headers } = {}) {
    return request(STRIPE_API + path, {
      method,
      token: this.key,
      headers: { ...headers, ...(this.account && { 'Stripe-Account': this.account }) },
      body: fields && form(fields),
    });
  }
  sessionPath(row) {
    return '/checkout/sessions/' + encodeURIComponent(row.session);
  }
  /** Opens the page for a booking. `manage` is where the guest comes back to, paid or not. */
  async open(row, manage) {
    const when = new Intl.DateTimeFormat('en-US', {
      timeZone: row.guest_zone || this.brand.zone,
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(row.start);
    const session = await this.call(
      '/checkout/sessions',
      {
        mode: 'payment',
        submit_type: 'book',
        client_reference_id: row.id,
        customer_email: row.guest,
        payment_method_types: { 0: 'card' },
        line_items: {
          0: {
            quantity: 1,
            price_data: {
              currency: row.currency.toLowerCase(),
              unit_amount: row.amount,
              product_data: {
                name: this.brand.title,
                description: when + ', ' + row.minutes + ' minutes',
              },
            },
          },
        },
        payment_intent_data: { description: this.brand.title, metadata: { booking: row.id } },
        expires_at: Math.floor(row.closes / 1000),
        success_url: manage,
        cancel_url: manage,
      },
      // A repeat after a lost answer gets the same page, never a second one to pay on.
      { headers: { 'Idempotency-Key': 'booking.' + row.id + '.' + row.closes } },
    );
    if (!session?.id || !session.url?.startsWith('https://')) throw Error('Missing payment page');
    return { id: session.id, url: session.url };
  }
  /** `{ status: 'open' | 'expired' | 'paid', url?, intent? }`, checked against the booking. */
  async read(row) {
    const session = await this.call(this.sessionPath(row), undefined, { method: 'GET' });
    if (session?.id !== row.session || session.client_reference_id !== row.id)
      throw Error('Unexpected payment');
    if (session.status !== 'complete') return { status: session.status, url: session.url };
    if (
      session.payment_status !== 'paid' ||
      session.amount_total !== row.amount ||
      session.currency !== row.currency.toLowerCase() ||
      typeof session.payment_intent !== 'string'
    )
      throw Error('Unverified payment');
    return { status: 'paid', intent: session.payment_intent };
  }
  async close(row) {
    await this.call(this.sessionPath(row) + '/expire');
  }
  /**
   * Gives the whole payment back. It can't be given back twice: Stripe refuses more than was
   * paid, and says so when the owner already refunded it in Stripe.
   */
  async refund(row) {
    try {
      const refund = await this.call('/refunds', {
        payment_intent: row.intent,
        metadata: { booking: row.id },
      });
      if (!['succeeded', 'pending'].includes(refund?.status)) throw Error('Refund not accepted');
    } catch (error) {
      if (error.reason !== 'charge_already_refunded') throw error;
    }
  }
}
