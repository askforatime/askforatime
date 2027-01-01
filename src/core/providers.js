import { bytes, url64 } from './crypto.js';
import { Branding } from './branding.js';
import { EventTypes } from './event-types.js';
import { lower, request } from './providers/remote.js';
import { OAuthGrants } from './providers/grants.js';
import { Availability } from './providers/availability.js';
import { GoogleCalendar } from './providers/google-calendar.js';
import { carriesInvitation, composeMessage } from './providers/mail.js';
import { ResendMail } from './providers/resend.js';
import { StripePayments } from './providers/stripe.js';

export { RemoteError } from './providers/remote.js';

/**
 * Everything the engine asks of the outside world, from `OWNER_CONFIG_JSON`: busy times from
 * every configured calendar, the organizer calendar it writes bookings to, and Gmail. This is
 * the only code that leaves the Worker; the parts live in ./providers/. With
 * `MAIL_PROVIDER=resend` booking mail goes through Resend (`RESEND_API_KEY`, `MAIL_FROM`)
 * instead of the organizer's Gmail, as the hosted service does.
 *
 * A meeting with a price needs `STRIPE_SECRET_KEY`, the key of the owner's own Stripe account.
 * The hosted service gives its platform's key and the owner's connected account, `STRIPE_ACCOUNT`.
 *
 * The engine relies on: busy, get, create, discardable, discard, check, invite, move, cancel,
 * mail, and for paid meetings openPayment, payment, closePayment and refundPayment. test/support.js has an in-memory stand-in with the same shape.
 */
export class Providers {
  constructor(env, sql, keypair, { onCalendarsRead } = {}) {
    this.owner = JSON.parse(env.OWNER_CONFIG_JSON);
    this.owner.outlook ??= [];
    this.brand = new Branding(env);
    this.destination = this.owner.destination;
    const types = new EventTypes(JSON.parse(env.POLICY_JSON));
    if (env.STRIPE_SECRET_KEY)
      this.stripe = new StripePayments(env.STRIPE_SECRET_KEY, this.brand, env.STRIPE_ACCOUNT);
    else if (types.all().some((type) => type.price))
      throw Error('A meeting with a price needs STRIPE_SECRET_KEY');
    const writers = this.owner.google.filter((g) =>
      g.calendars.some((c) => lower(c.calendar_id) === lower(this.destination)),
    );
    if (writers.length !== 1) throw Error('Incomplete booking calendar configuration');
    this.writer = writers[0].account;
    this.grants = new OAuthGrants(env, sql, keypair);
    // The parts ask for tokens through this.token, so a test can stand in for every grant.
    const tokens = { token: (provider, account) => this.token(provider, account) };
    this.availability = new Availability(this.owner, tokens, types.zone, onCalendarsRead);
    this.calendar = new GoogleCalendar({
      destination: this.destination,
      writer: this.writer,
      tokens,
      brand: this.brand,
    });
    if (env.MAIL_PROVIDER === 'resend')
      this.resend = new ResendMail({
        apiKey: env.RESEND_API_KEY,
        from: env.MAIL_FROM,
        brand: this.brand,
        destination: this.destination,
      });
  }
  token(provider, account) {
    return this.grants.token(provider, account);
  }
  busy(from, to) {
    return this.availability.busy(from, to);
  }
  get(id) {
    return this.calendar.get(id);
  }
  create(row) {
    return this.calendar.create(row);
  }
  discardable(row, event, expired) {
    return this.calendar.discardable(row, event, expired);
  }
  discard(row, event, expired) {
    return this.calendar.discard(row, event, expired);
  }
  check(row, event, start, options) {
    return this.calendar.check(row, event, start, options);
  }
  invite(row, event, manage) {
    return this.calendar.invite(row, event, manage);
  }
  move(row, event, manage) {
    return this.calendar.move(row, event, manage);
  }
  cancel(row, event, manage) {
    return this.calendar.cancel(row, event, manage);
  }
  /** The booking's payment, from the owner's Stripe account. */
  get payments() {
    if (!this.stripe) throw Error('Missing STRIPE_SECRET_KEY');
    return this.stripe;
  }
  openPayment(row, manage) {
    return this.payments.open(row, manage);
  }
  payment(row) {
    return this.payments.read(row);
  }
  closePayment(row) {
    return this.payments.close(row);
  }
  refundPayment(row) {
    return this.payments.refund(row);
  }
  /** Sends one mail about a booking, from Gmail or Resend, and returns the message id. */
  async mail(row, kind, event, url) {
    if (carriesInvitation(kind) && !this.check(row, event, row.start, { guest: true, manage: url }))
      throw Error('Unverified invitation');
    if (this.resend) return this.resend.send(row, kind, event, url);
    const content = composeMessage(row, kind, event, url, {
      brand: this.brand,
      destination: this.destination,
    });
    let token;
    try {
      token = await this.token('google', this.writer);
    } catch (error) {
      // Nothing reached Gmail, so the mail may be retried.
      error.beforeSend = true;
      throw error;
    }
    const result = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      token,
      body: { raw: url64(bytes(content)) },
    });
    if (!result.id) throw Error('Missing email receipt');
    return result.id;
  }
}
