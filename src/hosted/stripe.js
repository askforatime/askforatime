import { bytes } from '../core/crypto.js';
import { request } from '../core/providers/remote.js';

const API = 'https://api.stripe.com/v1';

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
 * Billing through Stripe's hosted pages, so no card ever reaches the service. A plan is a
 * yearly (`STRIPE_PRICE_YEARLY`) or monthly (`STRIPE_PRICE_MONTHLY`) subscription that starts
 * with a trial, plus a one-time $0.99 (`STRIPE_PRICE_TRIAL`) charged at checkout. Cancelling and card changes happen in Stripe's
 * billing portal.
 *
 * With `STRIPE_MANAGED_PAYMENTS` on, Stripe's Managed Payments sells the plan as merchant of
 * record (shown to buyers as Link) and works out and files sales tax and VAT. It applies only
 * to subscriptions started after it is turned on.
 */
export class Billing {
  constructor({
    secretKey,
    webhookSecret,
    yearlyPrice,
    monthlyPrice,
    trialPrice,
    trialDays,
    managedPayments,
    origin,
  }) {
    this.secretKey = secretKey;
    this.webhookSecret = webhookSecret;
    this.yearlyPrice = yearlyPrice;
    this.monthlyPrice = monthlyPrice || '';
    this.trialPrice = trialPrice;
    this.trialDays = Number(trialDays) || 30;
    this.managedPayments = ['on', 'true', '1', true].includes(managedPayments);
    this.origin = origin;
  }
  call(path, fields, method = 'POST') {
    return request(API + path, {
      method,
      token: this.secretKey,
      body: fields && form(fields),
    });
  }
  /** The plan lengths on offer: a year always, a month when it has a price. */
  get periods() {
    return this.monthlyPrice ? ['year', 'month'] : ['year'];
  }
  async checkout(owner, email, period = 'year') {
    const price = period === 'month' && this.monthlyPrice ? this.monthlyPrice : this.yearlyPrice;
    const session = await this.call('/checkout/sessions', {
      mode: 'subscription',
      client_reference_id: owner,
      customer_email: email,
      line_items: {
        0: { price, quantity: 1 },
        1: { price: this.trialPrice, quantity: 1 },
      },
      subscription_data: { trial_period_days: this.trialDays, metadata: { owner } },
      // Managed Payments refuses automatic_tax, payment_method_types, customer_update and the
      // like, so the session must never gain them while this is on.
      managed_payments: this.managedPayments ? { enabled: true } : undefined,
      success_url: this.origin + '/?welcome=1',
      cancel_url: this.origin + '/',
    });
    return { id: session.id, url: session.url };
  }
  /** A checkout's state: `{ status: 'open' | 'complete' | 'expired', url }`. */
  async session(id) {
    const session = await this.call(
      '/checkout/sessions/' + encodeURIComponent(id),
      undefined,
      'GET',
    );
    return { status: session.status, url: session.url };
  }
  async portal(customer) {
    const session = await this.call('/billing_portal/sessions', {
      customer,
      return_url: this.origin + '/',
    });
    return session.url;
  }
  cancel(subscription) {
    return this.call('/subscriptions/' + encodeURIComponent(subscription), undefined, 'DELETE');
  }
  /**
   * The event in a webhook request, once its Stripe-Signature proves Stripe sent it within the
   * last five minutes; otherwise null.
   */
  async event(payload, header, now = Date.now()) {
    const parts = Object.fromEntries(
      String(header ?? '')
        .split(',')
        .map((p) => p.split('=')),
    );
    const t = Number(parts.t),
      v1 = parts.v1 ?? '';
    if (!t || Math.abs(now / 1000 - t) > 300 || !/^[0-9a-f]{64}$/.test(v1)) return null;
    const key = await crypto.subtle.importKey(
      'raw',
      bytes(this.webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const mac = Uint8Array.from(v1.match(/../g), (h) => parseInt(h, 16));
    const valid = await crypto.subtle.verify('HMAC', key, mac, bytes(t + '.' + payload));
    return valid ? JSON.parse(payload) : null;
  }
}

// Newer API versions keep the period on each subscription item rather than the subscription.
const periodEnd = (subscription) =>
  subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end ?? null;

/**
 * What a webhook event means for an owner's plan: `{ owner?, customer, state }`, or null for an
 * event the service ignores.
 */
export function planChange(event) {
  const object = event?.data?.object ?? {};
  switch (event?.type) {
    case 'checkout.session.completed':
      return {
        owner: object.client_reference_id,
        customer: object.customer,
        state: { customer: object.customer, subscription: object.subscription, checkout: null },
      };
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return {
        owner: object.metadata?.owner,
        customer: object.customer,
        state: {
          customer: object.customer,
          subscription: object.id,
          status: event.type.endsWith('deleted') ? 'canceled' : object.status,
          renews: object.cancel_at_period_end ? null : periodEnd(object),
          ends: object.cancel_at_period_end ? periodEnd(object) : null,
        },
      };
    default:
      return null;
  }
}
