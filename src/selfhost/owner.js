import { b64, seal, unseal } from '../core/crypto.js';
import { Branding } from '../core/branding.js';
import { checkGmail, sendThroughGmail } from '../core/providers/gmail.js';
import { composeNotice } from '../core/providers/mail.js';
import { digest, sameText } from '../hosted/devices.js';
import { GOOGLE_SCOPES, GoogleSignIn } from '../hosted/google.js';
import { MicrosoftConsent } from '../hosted/microsoft.js';
import { HostedOwner } from '../hosted/owner.js';
import { Sessions } from '../hosted/session.js';
import { mailArt } from '../mail/art.js';
import { Pages } from '../surfaces/pages.js';
import { previewArt } from '../surfaces/previews.js';
import { markup } from '../surfaces/html.js';
import { Check, OWNER, SetupConsole } from './console.js';

/** Where the owner sets up and changes a self-hosted link, on the link's own address. */
export const SETUP = '/setup';
const MIN_CODE = 12;
const QUARTER = 15 * 60000;
const WEEK = 7 * 86400000;

const outcome = (diagnostic) =>
  diagnostic?.endsWith('/accessNotConfigured') ? Check.ApiOff : Check.Failed;

/** A code nobody guesses, in letters that are hard to misread: "kq7m-x2fp-9dhw-3ctv". */
function newCode() {
  const letters = 'abcdefghjkmnpqrstvwxyz23456789';
  const picked = [];
  // Bytes past the last whole run of the alphabet are thrown away, so each letter is as likely.
  while (picked.length < 16)
    for (const n of crypto.getRandomValues(new Uint8Array(24)))
      if (n < 240 && picked.length < 16) picked.push(letters[n % letters.length]);
  return picked.join('').match(/.{4}/g).join('-');
}

/**
 * A self-hosted link that its owner sets up in the browser, at /setup. It keeps everything in
 * its own storage: the owner's Google app, their sign-in, hours and calendars. It is the hosted
 * service's owner record and pages for one owner, without the names and the billing, and with
 * Gmail for the mail.
 *
 * A deployment that has `OWNER_CONFIG_JSON` never comes here (see src/service.js).
 *
 * @param env `SETUP_CODE` opens the setup page. All else is optional: `PUBLIC_ORIGIN` (the
 *   address set up is used without it), `BOOKING_KEY` (one is made without it), `POLICY_JSON`
 *   (replaces the hours on the page), `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`, and
 *   what a booking service reads, such as `SURFACES`, `THEME` and `MEETING_TITLE`.
 */
export class SelfHostedOwner extends HostedOwner {
  constructor(storage, env, options) {
    super(storage, env, options);
    this.tries = { until: 0, by: new Map() };
    if (env.PUBLIC_ORIGIN) this.moveTo(env.PUBLIC_ORIGIN);
  }
  get(key) {
    const row = this.storage.sql.exec('SELECT value FROM hosted WHERE key=?', key).toArray()[0];
    return row ? JSON.parse(row.value) : undefined;
  }
  put(key, value) {
    this.storage.sql.exec(
      'INSERT OR REPLACE INTO hosted(key, value) VALUES(?, ?)',
      key,
      JSON.stringify(value),
    );
    this.built = null;
    return value;
  }
  drop(key) {
    this.storage.sql.exec('DELETE FROM hosted WHERE key=?', key);
  }

  // What a hosted owner takes from the service's settings, kept here instead.
  get key() {
    return (
      this.env.BOOKING_KEY ||
      this.get('key') ||
      this.put('key', b64(crypto.getRandomValues(new Uint8Array(32))))
    );
  }
  async bookingKey() {
    return this.key;
  }
  /** Where the link lives: `PUBLIC_ORIGIN`, or the address its owner set it up at. */
  get origin() {
    return this.env.PUBLIC_ORIGIN || this.get('origin');
  }
  /** Moves the link to a new address. Links to the old one lead there. Says if it moved. */
  moveTo(origin) {
    const before = this.get('origin');
    if (origin === before) return false;
    if (before) this.put('origins', [...new Set([...(this.get('origins') ?? []), before])]);
    this.put('origin', origin);
    return !!before;
  }
  get consoleOrigin() {
    return this.origin;
  }
  get calendarsAddress() {
    return this.origin + SETUP + '/calendars';
  }
  get usesGmail() {
    return this.env.MAIL_PROVIDER !== 'resend';
  }
  get scopes() {
    return this.usesGmail
      ? [...GOOGLE_SCOPES, 'https://www.googleapis.com/auth/gmail.send']
      : GOOGLE_SCOPES;
  }
  get live() {
    const { record } = this;
    return !!record && !record.paused;
  }

  // The owner's own Google app.
  get googleClientId() {
    return this.get('google')?.id;
  }
  async googleClient() {
    const { id, secret } = this.get('google');
    return {
      client_id: id,
      client_secret: await unseal((await this.keys()).storage, 'google app', secret),
    };
  }
  async saveGoogleClient(id, secret) {
    this.put('google', {
      id,
      secret: await seal((await this.keys()).storage, 'google app', secret),
    });
  }

  // The setup code: from the settings, or made by the server and shown in its log.
  get code() {
    return this.env.SETUP_CODE || this.get('code');
  }
  /** Whether the code set by the owner is too easy to guess to open anything. */
  get weakCode() {
    return !!this.code && this.code.trim().length < MIN_CODE;
  }
  /** The code to show the owner in a server's log, until the link is set up. */
  codeToShow() {
    if (this.record || this.env.SETUP_CODE) return null;
    return this.get('code') ?? this.put('code', newCode());
  }
  /** Checks a code. After ten wrong ones an address waits for the next quarter of an hour. */
  async opens(code, address) {
    const now = this.now();
    if (now >= this.tries.until) this.tries = { until: now + QUARTER, by: new Map() };
    const n = this.tries.by.get(address) ?? 0;
    if (!this.code || this.weakCode || n >= 10 || this.tries.by.size > 5000) return false;
    const right = sameText(await digest(String(code ?? '').trim()), await digest(this.code.trim()));
    if (!right) this.tries.by.set(address, n + 1);
    return right;
  }

  /** The first sign-in finishes the setup, so a code that was in a log stops working. */
  async signIn(who) {
    const record = await super.signIn({ id: OWNER, name: '', ...who });
    this.drop('code');
    return record;
  }
  /** Reads the calendar and asks Gmail, so a switch left off in Google's console shows at once. */
  async check() {
    const app = await this.app(),
      { provider } = app.engine,
      now = Date.now(),
      { email } = this.record;
    const checks = { calendar: Check.Ok, mail: Check.Ok };
    await provider.busy(now, now + WEEK).catch(() => {});
    const failing = this.health['google:' + email];
    if (failing) checks.calendar = outcome(failing.reason);
    if (this.usesGmail)
      try {
        await checkGmail(await provider.token('google', email));
      } catch (error) {
        checks.mail = outcome(error?.diagnostic);
      }
    // put() would rebuild the booking service, which this does not change.
    this.storage.sql.exec(
      "INSERT OR REPLACE INTO hosted(key, value) VALUES('checks', ?)",
      JSON.stringify(checks),
    );
  }
  get checks() {
    return this.get('checks') ?? {};
  }

  async settings(record = this.record) {
    const { env } = this,
      base = await super.settings(record);
    return {
      ...env,
      ...base,
      PUBLIC_ORIGIN: this.origin,
      MEETING_TITLE: env.MEETING_TITLE || base.MEETING_TITLE,
      POLICY_JSON: env.POLICY_JSON || base.POLICY_JSON,
      OAUTH_CLIENTS_JSON: JSON.stringify({
        ...JSON.parse(base.OAUTH_CLIENTS_JSON),
        google: await this.googleClient(),
      }),
      SURFACES: env.SURFACES,
      THEME: env.THEME,
      MAIL_PROVIDER: env.MAIL_PROVIDER,
    };
  }
  async tellOwner(key, mail) {
    if (!this.usesGmail) return super.tellOwner(key, mail);
    const { email } = this.record,
      { provider } = (await this.app()).engine;
    return sendThroughGmail(
      await provider.token('google', email),
      composeNotice({ address: email, id: key, ...mail }),
    );
  }

  async console(origin) {
    const google = this.googleClientId && (await this.googleClient());
    const { MICROSOFT_CLIENT_ID: id, MICROSOFT_CLIENT_SECRET: secret } = this.env;
    return new SetupConsole({
      base: SETUP,
      origin,
      me: this,
      owner: () => this,
      sessions: new Sessions(this.key, () => this.now()),
      google:
        google &&
        new GoogleSignIn({
          clientId: google.client_id,
          clientSecret: google.client_secret,
          redirect: origin + SETUP + '/auth/google',
        }),
      microsoft:
        id &&
        secret &&
        new MicrosoftConsent({
          clientId: id,
          clientSecret: secret,
          redirect: origin + SETUP + '/auth/microsoft',
        }),
    });
  }
  async fetch(request) {
    const url = new URL(request.url),
      pages = new Pages(new Branding({ OWNER_NAME: this.record?.displayName ?? 'Ask for a time' })),
      isSetup = url.pathname === SETUP || url.pathname.startsWith(SETUP + '/'),
      isRead = request.method === 'GET';
    // The setup page may be opened at a new address, which is how the link moves there.
    if (this.origin && url.origin !== this.origin && !(isSetup && !this.env.PUBLIC_ORIGIN)) {
      if (isRead && this.get('origins')?.includes(url.origin))
        return Response.redirect(this.origin + url.pathname + url.search, 308);
      return new Response('Unknown host', { status: 404 });
    }
    // The setup page and a resting link need these too, and there may be no booking service yet.
    const font = isRead && /^\/fonts\/([a-z0-9-]+)\.woff2$/.exec(url.pathname)?.[1],
      art = isRead && ((font && pages.font(font)) || mailArt(url) || previewArt(url));
    if (art) return art;
    if (isSetup) {
      url.pathname = url.pathname.slice(SETUP.length) || '/';
      return (await this.console(url.origin)).answer(request, url);
    }
    if (!this.record)
      return pages.page(
        'Not set up yet',
        markup`<p>Nobody can book here yet. Is this your link? <a href="${SETUP}">Set it up</a>, and I’ll help you through it.</p>`,
        404,
        { mood: 'asking', say: 'I’m new here.' },
      );
    return super.fetch(request);
  }
}
