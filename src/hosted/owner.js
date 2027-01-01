import { BookingApp } from '../app.js';
import { Branding } from '../core/branding.js';
import { deliver } from '../core/providers/resend.js';
import { b64, bytes, keys, seal, unseal } from '../core/crypto.js';
import { Refusal, refuseUnless } from '../core/refusal.js';
import { Actor } from '../operations/actor.js';
import { Pages } from '../surfaces/pages.js';
import { Connections } from './connections.js';
import { MAX_DEVICES, digest, newDevice, parseDeviceKey, sameText } from './devices.js';
import { GOOGLE_SCOPES, GoogleSignIn } from './google.js';
import { Lookout } from './lookout.js';
import { priceOf } from './payouts.js';

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
/** Billing states in which a link takes bookings. A failed renewal keeps it open while Stripe retries. */
const LIVE = new Set(['trialing', 'active', 'past_due']);

/** How many calls one link answers through the shared assistant address in 15 minutes. */
export const ASKS_PER_LINK = 120;

/** The settings a new owner starts with: weekdays 9 to 5, 30-minute meetings. */
export const DEFAULT_SETTINGS = {
  zone: 'America/New_York',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start: '09:00',
  end: '17:00',
  lengths: [30],
};

const newToken = () => b64(crypto.getRandomValues(new Uint8Array(24))).replace(/[+/=]/g, '');

/** The booking key of one owner, derived from the service key, so no two owners share one. */
export async function ownerKey(serviceKey, owner) {
  const secret = Uint8Array.from(atob(serviceKey), (c) => c.charCodeAt(0));
  if (secret.length !== 32) throw Error('Invalid hosted key');
  const root = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: bytes('askforatime-hosted-v1'), info: bytes(owner) },
    root,
    256,
  );
  return b64(bits);
}

/** The scheduling policy, in POLICY_JSON's shape, for an owner's settings and prices. */
export function policyOf(settings, prices) {
  const hours = [[settings.start, settings.end]];
  return {
    owner_zone: settings.zone,
    defaults: {
      weekly_hours: Object.fromEntries(settings.days.map((d) => [d, hours])),
      horizon_days: 30,
      notice_minutes: 240,
      buffer_before_minutes: 0,
      buffer_after_minutes: 0,
      reminder_minutes: 1440,
    },
    event_types: Object.fromEntries(
      settings.lengths.map((m) => [
        m + 'min',
        {
          minutes: m,
          step_minutes: m,
          daily_limit: m > 30 ? 4 : 6,
          title: m + '-minute call',
          ...priceOf(prices, m),
        },
      ]),
    ),
    bookings: { web: 'direct', agents: 'confirm', hold_minutes: 120, max_holds: 6 },
  };
}

/** The IANA name of a time zone, or '' when it isn't one. */
export function zoneOf(name) {
  if (!name) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return '';
  }
}

/** Checks settings sent from the settings page, and returns them in their stored form. */
export function checkSettings(input) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const days = DAYS.filter((d) => input.days?.includes(d));
  const lengths = [15, 30, 45, 60].filter((m) => input.lengths?.map(Number).includes(m));
  const zone = zoneOf(input.zone);
  if (!zone || !days.length || !lengths.length) return null;
  if (!time.test(input.start) || !time.test(input.end) || input.start >= input.end) return null;
  return { zone, days, start: input.start, end: input.end, lengths };
}

/**
 * One hosted owner: their account record and, once they have a plan, their booking service.
 * The record is kept in this object's own storage. The booking service is the same BookingApp
 * a self-hosted copy runs, given the settings a self-hoster would put in wrangler.jsonc.
 *
 * @param env the hosted Worker's settings: HOSTED_DOMAIN, HOSTED_KEY, GOOGLE_CLIENT_ID,
 *   GOOGLE_CLIENT_SECRET, RESEND_API_KEY, MAIL_FROM, PRIVACY_URL, JOIN_URL, APP_HOST, SUPPORT_EMAIL,
 *   and STRIPE_CONNECT_KEY where owners can charge.
 * @param options passed to BookingApp (tests give a provider and a clock).
 */
export class HostedOwner {
  constructor(storage, env, options = {}) {
    this.storage = storage;
    this.env = env;
    this.options = { onCalendarsRead: (results) => this.noteHealth(results), ...options };
    this.connections = new Connections(this);
    this.lookout = new Lookout(this);
    this.prepare();
  }
  prepare() {
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS hosted(key TEXT PRIMARY KEY, value TEXT)');
  }
  now() {
    return (this.options.clock ?? Date.now)();
  }
  /** The record, for the account pages. A method, so it can be called across objects. */
  describe() {
    return this.record;
  }
  get record() {
    const row = this.storage.sql.exec("SELECT value FROM hosted WHERE key='record'").toArray()[0];
    return row ? JSON.parse(row.value) : null;
  }
  save(record) {
    this.storage.sql.exec(
      "INSERT OR REPLACE INTO hosted(key, value) VALUES('record', ?)",
      JSON.stringify(record),
    );
    this.built = null;
    return record;
  }
  /**
   * The calendars that could not be read last time: { source: { since, reason } }, and `told` once
   * the owner has been emailed about it, or `tries` while that email fails.
   */
  get health() {
    const row = this.storage.sql.exec("SELECT value FROM hosted WHERE key='health'").toArray()[0];
    return row ? JSON.parse(row.value) : {};
  }
  /** Keeps which calendars fail and since when. Written only when that changes. */
  noteHealth(results) {
    const before = this.health,
      after = {};
    for (const { source, error } of results)
      if (error)
        after[source] = {
          ...before[source],
          since: before[source]?.since ?? this.now(),
          reason: error.diagnostic ?? 'internal',
        };
    this.saveHealth(before, after);
    this.lookout.watch();
  }
  clearHealth(source) {
    const { [source]: _, ...rest } = this.health;
    this.saveHealth(this.health, rest);
  }
  saveHealth(before, after) {
    const text = JSON.stringify(after);
    if (text !== JSON.stringify(before))
      this.storage.sql.exec("INSERT OR REPLACE INTO hosted(key, value) VALUES('health', ?)", text);
  }
  /** The BOOKING_KEY of this owner's link. */
  bookingKey(owner) {
    return ownerKey(this.env.HOSTED_KEY, owner);
  }
  async keys(owner) {
    return keys(await this.bookingKey(owner));
  }
  /** The Google app that owners sign in to, and what the account bookings go to grants it. */
  get googleClientId() {
    return this.env.GOOGLE_CLIENT_ID;
  }
  get scopes() {
    return GOOGLE_SCOPES;
  }
  /** Where the owner's own pages are, for the mail that leads to them. */
  get consoleOrigin() {
    return 'https://' + this.env.APP_HOST;
  }
  get calendarsAddress() {
    return this.consoleOrigin + '/calendars';
  }
  /** Mails the owner themself. The same `key` is not sent twice. */
  tellOwner(key, { subject, html, text }) {
    const { env, record } = this;
    return deliver(env.RESEND_API_KEY, key, {
      from: 'Ask for a time <' + env.MAIL_FROM + '>',
      to: [record.email],
      ...(env.SUPPORT_EMAIL && { reply_to: env.SUPPORT_EMAIL }),
      subject,
      html,
      text,
    });
  }
  /**
   * Creates the owner on their first sign-in, or refreshes their Google grant on a later one.
   * The refresh token is sealed with the owner's own key before it is stored. A new owner's
   * hours start in the time zone their browser reported, when it sent one.
   */
  async signIn({ id, name, email, subject, displayName, refresh, zone }) {
    const existing = this.record;
    if (existing && existing.id !== id) throw Error('Owner mismatch');
    const sealed = refresh
      ? await seal((await this.keys(id)).storage, 'hosted refresh', refresh)
      : existing?.refresh;
    if (!sealed) throw Error('Missing refresh token');
    this.clearHealth('google:' + email);
    return this.save({
      // Signed-in phones and connected calendars outlive a new sign-in.
      ...existing,
      id,
      name: existing?.name ?? name,
      email,
      subject,
      displayName: existing?.displayName ?? displayName ?? email.split('@')[0],
      refresh: sealed,
      ownerToken: existing?.ownerToken ?? newToken(),
      settings: existing?.settings ?? {
        ...DEFAULT_SETTINGS,
        zone: zoneOf(zone) || DEFAULT_SETTINGS.zone,
      },
      paused: existing?.paused ?? false,
      billing: existing?.billing ?? { status: 'none' },
      created: existing?.created ?? Date.now(),
    });
  }
  /** Replaces the owner key, so an assistant holding the old one loses access. */
  newKey() {
    return this.update({ ownerToken: newToken() });
  }
  update(changes) {
    const record = this.record;
    if (!record) throw Error('Unknown owner');
    return this.save({ ...record, ...changes });
  }
  /**
   * Signs in one phone or tablet and returns its device key, which is shown to the app once.
   * The id comes from the sign-in code, so the same code never makes a second device.
   */
  async addDevice(id, name) {
    const record = this.record;
    if (!record) throw Error('Unknown owner');
    const devices = record.devices ?? [];
    if (devices.some((d) => d.id === id)) return null;
    const { key, entry } = await newDevice(record.id, id, name, Date.now());
    this.update({ devices: [...devices, entry].slice(-MAX_DEVICES) });
    return key;
  }
  /** The signed-in device a device key names, or null. */
  async deviceOf(key) {
    const parsed = parseDeviceKey(key);
    const record = this.record;
    if (!parsed || !record || parsed.owner !== record.id) return null;
    const entry = (record.devices ?? []).find((d) => d.id === parsed.device);
    return entry && sameText(entry.hash, await digest(parsed.secret)) ? entry : null;
  }
  /** Signs a device out: its key stops working at once. */
  removeDevice(id) {
    const record = this.record;
    if (!record) return;
    this.update({ devices: (record.devices ?? []).filter((d) => d.id !== id) });
  }
  /**
   * A phone signs in to its owner's link with its own device key. The booking service knows only
   * the owner key, so a request carrying a valid device key is passed on carrying the owner key.
   */
  async asOwner(request) {
    const bearer = /^Bearer (d1\.\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!bearer || !(await this.deviceOf(bearer))) return request;
    const headers = new Headers(request.headers);
    headers.set('Authorization', 'Bearer ' + this.record.ownerToken);
    return new Request(request, { headers });
  }
  // The account page's calendar actions, by the name the Durable Object exposes them under.
  calendars() {
    return this.connections.describe();
  }
  connectedSubjects() {
    return this.connections.list.filter((c) => c.kind === 'google').map((c) => c.subject);
  }
  /** Connects a calendar of one kind. Returns `{ problem }` when it can't be read. */
  async connectCalendar(kind, details) {
    if (kind === 'google') return this.connections.addGoogle(details);
    if (kind === 'microsoft') return this.connections.addMicrosoft(details);
    if (kind === 'calendar')
      return this.connections.addGoogleCalendar(details.account, details.calendar);
    if (kind === 'apple') return this.connections.addApple(details.account, details.password);
    if (kind === 'feed') return this.connections.addFeed(details.link, details.name);
    throw Error('Unknown calendar kind');
  }
  chooseCalendars(id, paths) {
    this.connections.choose(id, paths);
  }
  disconnect(id, calendar) {
    return this.connections.remove(id, calendar);
  }
  /** Records what Stripe says about the owner's plan. */
  billing(state) {
    return this.update({ billing: { ...this.record.billing, ...state } });
  }
  get live() {
    const record = this.record;
    return !!record && !record.paused && LIVE.has(record.billing?.status);
  }
  /** The settings a self-hoster would deploy with, for this owner. */
  async settings(record = this.record) {
    const { env } = this;
    const refresh = await unseal(
      (await this.keys(record.id)).storage,
      'hosted refresh',
      record.refresh,
    );
    const client = { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET };
    const { config, grants } = await this.connections.settings(record, refresh);
    return {
      PUBLIC_ORIGIN: 'https://' + record.name + '.' + env.HOSTED_DOMAIN,
      OWNER_NAME: record.displayName,
      MEETING_TITLE: 'Meeting with ' + record.displayName,
      PRIVACY_URL: env.PRIVACY_URL,
      JOIN_URL: env.JOIN_URL,
      POLICY_JSON: JSON.stringify(policyOf(record.settings, record.prices)),
      // Kept while nothing has a price too, for the refunds of meetings that had one.
      ...(record.payments && {
        STRIPE_SECRET_KEY: env.STRIPE_CONNECT_KEY,
        STRIPE_ACCOUNT: record.payments.account,
      }),
      OWNER_CONFIG_JSON: JSON.stringify(config),
      OAUTH_CLIENTS_JSON: JSON.stringify({
        google: client,
        microsoft: {
          client_id: env.MICROSOFT_CLIENT_ID,
          client_secret: env.MICROSOFT_CLIENT_SECRET,
        },
      }),
      OAUTH_GRANTS_JSON: JSON.stringify(grants),
      BOOKING_KEY: await this.bookingKey(record.id),
      OWNER_TOKEN: record.ownerToken,
      SURFACES: 'api,mcp,a2a',
      THEME: 'tim',
      MAIL_PROVIDER: 'resend',
      RESEND_API_KEY: env.RESEND_API_KEY,
      MAIL_FROM: env.MAIL_FROM,
    };
  }
  /** The owner's booking service, built once per version of their record. */
  async app() {
    this.built ??= this.settings().then(
      (settings) => new BookingApp(this.storage, settings, this.options),
    );
    return this.built;
  }
  async fetch(request) {
    if (!this.live) {
      const pages = new Pages(new Branding({ OWNER_NAME: this.record?.displayName }));
      return pages.page('Link resting', '', 404, {
        mood: 'gone',
        say: 'This link isn’t taking bookings right now.',
      });
    }
    return (await this.app()).fetch(await this.asOwner(request));
  }
  /**
   * Runs one guest operation asked for at the shared assistant address (SharedMcp). Called across
   * objects, where an error loses its class, so a refusal comes back as a value.
   *
   * Meetings with a price are left out: the address is listed in assistant directories, and
   * ChatGPT's allows selling physical goods only. The link's own `/mcp` has them.
   */
  async ask(name, input) {
    try {
      refuseUnless(this.live, 404, 'This link isn’t taking bookings right now.');
      const { engine, registry, runner } = await this.app(),
        actor = new Actor('mcp'),
        operation = registry.outsideWeb(actor).find((o) => o.name === name);
      refuseUnless(operation, 404, 'Unknown operation.');
      const paid = (slug) => engine.types.bySlug(slug)?.price,
        refuse = () => {
          throw new Refusal(
            403,
            'This meeting can’t be booked from here. The person can book it on the calendar’s own booking page.',
          );
        };
      if (typeof input?.event_type === 'string' && paid(input.event_type)) refuse();
      // Assistants share their company's addresses, so the link is what is counted.
      await engine.throttle('shared address', 'mcp', ASKS_PER_LINK);
      const result = await runner.run(operation, input, actor);
      if (result.price) refuse();
      if (result.event_types) result.event_types = result.event_types.filter((type) => !type.price);
      return { result };
    } catch (error) {
      if (error instanceof Refusal)
        return { refusal: { status: error.status, message: error.message } };
      throw error;
    }
  }
  async alarm() {
    if (!this.record) return;
    await (await this.app()).alarm();
    await this.lookout.check();
  }
  /**
   * Closes the link and settles its open payments, before `erase`. Meetings already paid for stay
   * on the calendar, and their money is with the owner.
   */
  async settlePayments() {
    if (!this.record?.payments) return;
    this.update({ paused: true });
    await (await this.app()).engine.payments.windUp();
  }
  /**
   * Revokes the Google grants, then deletes everything this object holds: the record, the
   * ledger, the connected calendars and the sealed grants. `keep` lists connected Google
   * accounts that have a link of their own, which revoking would cut off.
   */
  async erase(keep = []) {
    const record = this.record;
    if (record) {
      const { storage } = await this.keys(record.id);
      await GoogleSignIn.revoke(await unseal(storage, 'hosted refresh', record.refresh));
      for (const c of this.connections.list)
        if (c.kind === 'google' && !keep.includes(c.subject))
          await GoogleSignIn.revoke(await this.connections.secretOf(c));
    }
    this.built = null;
    await this.storage.deleteAll();
    // The object can be asked again later in its life, so it is left empty rather than broken.
    this.prepare();
  }
}
