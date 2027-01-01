import { Branding } from '../core/branding.js';
import { url64 } from '../core/crypto.js';
import { link, markup } from '../surfaces/html.js';
import { Pages } from '../surfaces/pages.js';
import { AppApi } from './app-api.js';
import { APP_RETURN, AppCodes } from './devices.js';
import {
  SWITCHES_SCRIPT,
  addPage,
  addStep,
  calendarProblem,
  calendarsPage,
  calendarsSection,
  headline,
  summaryOf,
} from './calendars-page.js';
import { GOOGLE_BUSY_SCOPES, GOOGLE_SCOPES, GoogleSignIn } from './google.js';
import { cookies } from './session.js';
import { normalName } from './names.js';
import { DAYS, checkSettings, zoneOf } from './owner.js';
import { checkPrices, paymentsSection } from './payouts.js';
import { planChange } from './stripe.js';

const OAUTH_COOKIE = '__Host-aft-oauth';
const MICROSOFT_COOKIE = '__Host-aft-microsoft';
const PLAN = {
  none: 'Not started',
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Payment due',
  canceled: 'Cancelled',
  unpaid: 'Unpaid',
  incomplete: 'Waiting for payment',
};
const DAY_NAMES = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};
/**
 * Fills in the browser's time zone at sign-up, turns on the copy button for the owner key,
 * reloads the account page while Stripe confirms a plan, and saves calendar switches.
 */
const SCRIPT =
  "const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;for(const i of document.querySelectorAll('input[type=hidden][name=zone]'))i.value=zone;" +
  "for(const b of document.querySelectorAll('[data-copy]')){b.hidden=false;b.addEventListener('click',async()=>{await navigator.clipboard.writeText(document.getElementById(b.dataset.copy).textContent);b.textContent='Copied';});}" +
  "if(document.querySelector('[data-wait]'))setTimeout(()=>location.replace('/'),4000);" +
  SWITCHES_SCRIPT;
const ZONES = (() => {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
})();
/** What each plan length costs, as the account page says it. Stripe's prices must match. */
const PRICES = { trial: '$0.99', year: '$19.99 a year', month: '$1.99 a month' };
const EARLY_LIST = 'https://askforatime.com/early-list/';
const SELF_HOST = 'https://askforatime.com/guides/self-host/';
const date = (seconds) =>
  new Date(seconds * 1000).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * The account pages at the hosted app's host (my.askforatime.com): claim a name, sign in with
 * Google, start the plan, change hours, and delete everything. Stripe's webhook lands here too.
 * The hosted rule that "people see three screens" bends here only for owners; guests still see
 * the slot picker and the manage link and nothing else.
 *
 * @param parts.directory the Directory (or a stub of its object).
 * @param parts.microsoft the MicrosoftConsent, or nothing where no Microsoft app is set up.
 * @param parts.payouts the Payouts, or nothing where owners can't charge their guests.
 * @param parts.places how many owners there may be; new people are sent to the early list once
 *   they are taken. Nothing set means no limit.
 * @param parts.owner (id) => the HostedOwner (or a stub of its object) for an owner id.
 * @param parts.base the path the pages live under, where they share a host with a booking link.
 */
export class Console {
  constructor({
    origin,
    linkDomain,
    places,
    directory,
    owner,
    google,
    microsoft,
    billing,
    payouts,
    sessions,
    codes,
    base = '',
  }) {
    /** The address of one of these pages, from its path under `base`. */
    this.at = (path) => (/^\/($|\?)/.test(path) && base ? base + path.slice(1) : base + path);
    this.origin = origin;
    this.linkDomain = linkDomain;
    this.places = places ? Number(places) : Infinity;
    this.directory = directory;
    this.owner = owner;
    this.google = google;
    this.microsoft = microsoft;
    this.billing = billing;
    this.payouts = payouts;
    this.sessions = sessions;
    this.codes = codes;
    /** What the account bookings go to must grant. */
    this.scopes = GOOGLE_SCOPES;
    this.pages = new Pages(new Branding({ OWNER_NAME: 'Ask for a time' }));
    this.api = new AppApi({ directory, owner, codes, link: (name) => this.link(name) });
  }
  page(title, body, status = 200, options) {
    const response = this.pages.page(title, body, status, options);
    // The forms here lead on to Google and Stripe.
    response.headers.set(
      'Content-Security-Policy',
      response.headers
        .get('Content-Security-Policy')
        // The calendar switches save themselves.
        .replace("default-src 'none'", "default-src 'none'; connect-src 'self'")
        .replace(
          "form-action 'self'",
          "form-action 'self' https://accounts.google.com https://login.microsoftonline.com https://checkout.stripe.com https://billing.stripe.com https://accounts.stripe.com https://connect.stripe.com",
        ),
    );
    return response;
  }
  /** Leads to one of these pages, by its path, or to another site. */
  go(href, cookie) {
    const response = this.pages.redirect(href.startsWith('/') ? this.at(href) : href);
    for (const c of [cookie].flat().filter(Boolean)) response.headers.append('Set-Cookie', c);
    return response;
  }
  link(name) {
    return 'https://' + name + '.' + this.linkDomain;
  }
  fetch(request) {
    return this.answer(request, new URL(request.url));
  }
  async answer(request, url) {
    const route = request.method + ' ' + url.pathname;
    if (route === 'POST /stripe/webhook') return this.webhook(request);
    if (route === 'GET /console.js')
      return new Response(SCRIPT, {
        headers: {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    if (url.pathname.startsWith(AppApi.PREFIX) && url.pathname !== '/app/signin')
      return this.api.fetch(request, url);
    const font = /^\/fonts\/([a-z0-9-]+)\.woff2$/.exec(url.pathname)?.[1];
    if (font && request.method === 'GET')
      return this.pages.font(font) ?? this.page('Page not found', '', 404, { mood: 'gone' });
    if (request.method === 'POST' && request.headers.get('Origin') !== this.origin)
      return this.page('Something went wrong', '', 403, { mood: 'gone' });
    const owner = await this.sessions.owner(request);
    switch (route) {
      case 'GET /':
        return owner ? this.home(owner, url) : this.welcome();
      case 'POST /start':
        return this.start(await request.formData());
      case 'GET /signin':
        return this.signIn('');
      case 'GET /app/signin':
        return this.appSignIn(url);
      case 'GET /auth/google':
        return this.callback(request, url);
      case 'GET /auth/microsoft':
        return this.connectMicrosoft(owner, request, url);
      case 'POST /signout':
        return this.go('/', this.sessions.clear());
    }
    if (!owner) return this.go('/');
    if (request.method === 'GET' && /^\/calendars(\/|$)/.test(url.pathname))
      return this.calendars(owner, url);
    // Stripe sends the browser back here when its page has expired.
    if (route === 'GET /payments/connect') return this.connectStripe(owner);
    const form = await request.formData().catch(() => new FormData());
    switch (route) {
      case 'POST /checkout':
        return this.checkout(owner, form.get('period'));
      case 'POST /billing':
        return this.portal(owner);
      case 'POST /settings':
        return this.settings(owner, form);
      case 'POST /pause':
        await this.owner(owner).update({ paused: form.get('paused') === '1' });
        return this.go('/');
      case 'POST /key':
        await this.owner(owner).newKey();
        return this.go('/?key=new');
      case 'POST /calendars/google':
        return this.signIn('', '', '', true);
      case 'POST /calendars/microsoft':
        return this.startMicrosoft();
      case 'POST /calendars/calendar':
      case 'POST /calendars/apple':
      case 'POST /calendars/feed':
        return this.connect(owner, url.pathname.split('/')[2], Object.fromEntries(form));
      case 'POST /calendars/choose':
        return this.choose(owner, form);
      case 'POST /calendars/remove':
        return this.disconnect(owner, form);
      case 'POST /payments/connect':
        return this.connectStripe(owner, true);
      case 'POST /payments/prices':
        return this.prices(owner, form);
      case 'POST /delete':
        return this.delete(owner, form);
    }
    return this.page('Page not found', '', 404, { mood: 'gone' });
  }
  /** Whether every place is taken. An owner who has a link signs in as before. */
  async isFull() {
    return this.places !== Infinity && (await this.directory.owners()) >= this.places;
  }
  async welcome(message = '') {
    if (await this.isFull())
      return this.page(
        'Opening soon',
        markup`<p>I’m only looking after a few links until we open to everyone. Join the early list and I’ll send you one email the day we do.</p><p>${link(EARLY_LIST, 'Join the early list')}</p><p>Want yours today? ${link(SELF_HOST, 'Run it yourself')}, free.</p><p>Already have a link? <a href="/signin">Sign in</a>.</p>`,
        200,
        { mood: 'asking', say: 'All my places are taken for now.' },
      );
    return this.page(
      'Get your link',
      markup`${message && markup`<p><strong>${message}</strong></p>`}<p>Pick a name for your link. Then sign in with Google, which also connects your calendar. It’s $0.99 to try, then $1.99 a month or $19.99 a year.</p><form method="post" action="/start"><input type="hidden" name="zone"><label>Your link <input name="name" required minlength="3" maxlength="30" pattern="[a-zA-Z][a-zA-Z0-9-]{2,29}" autocomplete="off" placeholder="sam"></label><p class="fine">It will be <code>name.${this.linkDomain}</code>.</p><button>Continue with Google</button></form><p>Already have a link? <a href="/signin">Sign in</a>.</p><p class="fine">Tim reads only when you’re busy, and changes only the meetings he books. <a href="https://askforatime.com/privacy/">Privacy</a> · <a href="https://askforatime.com/terms/">Terms</a></p><script src="/console.js" defer></script>`,
      200,
      { mood: 'asking', say: 'Let’s get you a link.' },
    );
  }
  async start(form) {
    if (await this.isFull()) return this.welcome();
    const name = normalName(form.get('name'));
    if (!name)
      return this.welcome(
        'Use 3 to 30 letters, numbers or hyphens, starting with a letter. Some names are reserved.',
      );
    if (await this.directory.ownerOfName(name))
      return this.welcome(name + ' is taken. Try another?');
    return this.signIn(name, zoneOf(form.get('zone')));
  }
  /**
   * A phone app's sign-in: the same Google sign-in, ending in a one-time code sent back to the
   * app at APP_RETURN instead of a session cookie. Only an owner who already has a link can sign
   * in this way; a new owner gets their link on the web first.
   */
  async appSignIn(url) {
    const challenge = url.searchParams.get('challenge');
    if (!AppCodes.challengeOk(challenge))
      return this.page('Something went wrong', '', 400, { mood: 'gone' });
    const app = url64(
      new TextEncoder().encode(JSON.stringify([url.searchParams.get('device') ?? '', challenge])),
    );
    return this.signIn('', '', app);
  }
  /** `more` connects a further Google account to the signed-in owner instead of signing in. */
  async signIn(name, zone = '', app = '', more = false) {
    const { url, state, verifier } = await this.google.start({
      scopes: more ? GOOGLE_BUSY_SCOPES : this.scopes,
    });
    return this.go(
      url,
      OAUTH_COOKIE +
        '=' +
        [state, verifier, name, encodeURIComponent(zone), app, more ? 'more' : ''].join('.') +
        '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=900',
    );
  }
  async callback(request, url) {
    const [state, verifier, wanted, zone, app, more] = (cookies(request)[OAUTH_COOKIE] ?? '').split(
      '.',
    );
    const clear = OAUTH_COOKIE + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
    if (!state || url.searchParams.get('state') !== state || !url.searchParams.get('code'))
      return this.go('/', clear);
    if (more) return this.connectGoogle(request, url.searchParams.get('code'), verifier, clear);
    const who = await this.google.finish(url.searchParams.get('code'), verifier, this.scopes);
    if (who.missing)
      return this.page(
        'Calendar permission needed',
        markup`<p>Tim needs to see when you’re busy and add the meetings he books. Please tick every box on Google’s page.</p><p><a href="${this.at('/')}">Try again</a></p>`,
        400,
        { mood: 'gone', say: 'I couldn’t reach your calendar.' },
      );
    return this.arrive(request, who, { wanted, zone, app }, clear);
  }
  /** Google has said who this is: opens their account, or makes one under the name they wanted. */
  async arrive(request, who, { wanted, zone, app }, clear) {
    let id = await this.directory.ownerOfSubject(who.subject);
    if (app) return this.appCallback(id, who, app, clear);
    if (!id) {
      const name = normalName(wanted);
      if (!name || (await this.isFull()))
        return this.welcome('You don’t have a link yet. Pick a name to start.');
      id = url64(crypto.getRandomValues(new Uint8Array(16)));
      if (!(await this.directory.claim(name, id)))
        return this.welcome(name + ' was just taken. Try another?');
      await this.directory.register(who.subject, id);
      await this.owner(id).signIn({ id, name, zone: decodeURIComponent(zone ?? ''), ...who });
    } else await this.owner(id).signIn({ id, ...who });
    return this.go('/', [clear, await this.sessions.cookie(id)]);
  }
  async connectGoogle(request, code, verifier, clear) {
    const id = await this.sessions.owner(request);
    if (!id) return this.go('/', clear);
    const who = await this.google.finish(code, verifier, GOOGLE_BUSY_SCOPES);
    if (who.missing || !who.refresh)
      return this.withCookie(calendarProblem(this, 'google', 'permission'), clear);
    return this.withCookie(await this.connect(id, 'google', who), clear);
  }
  async startMicrosoft() {
    if (!this.microsoft) return this.go('/calendars');
    const { url, state, verifier } = await this.microsoft.start();
    return this.go(
      url,
      MICROSOFT_COOKIE +
        '=' +
        [state, verifier].join('.') +
        '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=900',
    );
  }
  async connectMicrosoft(id, request, url) {
    const [state, verifier] = (cookies(request)[MICROSOFT_COOKIE] ?? '').split('.');
    const clear = MICROSOFT_COOKIE + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
    if (!id || !this.microsoft || !state || url.searchParams.get('state') !== state)
      return this.go('/', clear);
    const code = url.searchParams.get('code');
    const who = code ? await this.microsoft.finish(code, verifier) : { missing: ['consent'] };
    if (who.missing) return this.withCookie(calendarProblem(this, 'microsoft', 'consent'), clear);
    return this.withCookie(await this.connect(id, 'microsoft', who), clear);
  }
  /** Connects a calendar the owner gave, after it was read once, or says why it couldn't be. */
  async connect(id, kind, details) {
    const { problem, id: added } = await this.owner(id).connectCalendar(kind, details);
    // The new one is shown open, so the owner can choose which of its calendars count.
    return problem ? calendarProblem(this, kind, problem) : this.go('/calendars?open=' + added);
  }
  /** The calendars page, the choice of what to add, and the step for each kind. */
  async calendars(id, url) {
    const record = await this.owner(id).describe();
    if (!record) return this.go('/', this.sessions.clear());
    const connections = await this.owner(id).calendars(),
      [, , add, kind, ...rest] = url.pathname.split('/'),
      microsoft = !!this.microsoft;
    if (add === undefined)
      return calendarsPage(this, connections, record.settings.zone, url.searchParams.get('open'));
    if (add === 'add' && kind === undefined) return addPage(this, { microsoft });
    const again = connections.find((c) => c.id === url.searchParams.get('again'));
    return (
      (add === 'add' && !rest.length && addStep(this, kind, { connections, microsoft, again })) ||
      this.page('Page not found', '', 404, { mood: 'gone' })
    );
  }
  /** Which calendars of an account count. A switch asks for the new wording instead of a page. */
  async choose(id, form) {
    const which = form.get('id');
    await this.owner(id).chooseCalendars(which, form.getAll('on'));
    if (!form.has('live')) return this.go('/calendars?open=' + encodeURIComponent(which));
    const connections = await this.owner(id).calendars(),
      chosen = connections.find((c) => c.id === which);
    if (!chosen) return Response.json({}, { status: 404 });
    return Response.json(
      { headline: headline(connections), summary: summaryOf(chosen) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  async disconnect(id, form) {
    const grant = await this.owner(id).disconnect(
      form.get('id'),
      form.get('calendar') || undefined,
    );
    // Google revokes everything the account gave us, so one that has its own link keeps it.
    if (grant && !(await this.directory.ownerOfSubject(grant.subject)))
      await GoogleSignIn.revoke(grant.refresh);
    return this.go(
      '/calendars' + (form.get('calendar') ? '?open=' + encodeURIComponent(form.get('id')) : ''),
    );
  }
  async appCallback(id, who, app, clear) {
    if (!id)
      return this.withCookie(
        this.page(
          'Get your link first',
          markup`<p>You don’t have a link yet. Get one on the web, then sign in to the app.</p><p><a href="/">Get your link</a></p>`,
          200,
          { mood: 'asking', say: 'Let’s get you a link first.' },
        ),
        clear,
      );
    await this.owner(id).signIn({ id, ...who });
    const text = atob(app.replaceAll('-', '+').replaceAll('_', '/'));
    const [device, challenge] = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))),
    );
    const code = await this.codes.issue(id, device, challenge);
    return this.go(APP_RETURN + '?code=' + encodeURIComponent(code), clear);
  }
  /** The owner's name, zone, days, hours and meeting lengths. */
  hoursForm(record) {
    const { settings } = record;
    const chips = (field, values, chosen, label) =>
      values.map(
        (v) =>
          markup`<label class="chip"><input type="checkbox" name="${field}" value="${v}"${chosen.includes(v) ? markup` checked` : ''}>${label(v)}</label>`,
      );
    const zones = ZONES.includes(settings.zone) ? ZONES : [settings.zone, ...ZONES];
    const zoneOptions = zones.map(
      (z) =>
        markup`<option value="${z}"${z === settings.zone ? markup` selected` : ''}>${z.replaceAll('_', ' ')}</option>`,
    );
    return markup`<form method="post" action="${this.at('/settings')}"><label>Your name, as guests see it <input name="displayName" value="${record.displayName}" required maxlength="80"></label><label>Time zone <select name="zone" required>${zoneOptions}</select></label><fieldset><legend>Days</legend><div class="chips">${chips('days', DAYS, settings.days, (d) => DAY_NAMES[d])}</div></fieldset><div class="row"><label>From <input type="time" name="start" value="${settings.start}" required></label><label>To <input type="time" name="end" value="${settings.end}" required></label></div><fieldset><legend>Meeting lengths</legend><div class="chips">${chips('lengths', [15, 30, 45, 60], settings.lengths, (m) => m + ' min')}</div></fieldset><button>Save my hours</button></form>`;
  }
  /** The owner key, for the owner's own assistant. */
  assistantHelp(record) {
    return markup`<p>Your own AI assistant can manage your bookings with your owner key. Keep it secret, like a password.</p><details><summary>Show my owner key</summary><code class="key" id="owner-key">${record.ownerToken}</code><button type="button" class="quiet" data-copy="owner-key" hidden>Copy</button><form method="post" action="${this.at('/key')}"><button class="quiet">Make a new key</button></form><p class="fine">A new key stops the old one from working.</p></details><p><a href="https://askforatime.com/guides/connect-assistants/">How to connect an assistant</a></p>`;
  }
  async home(id, url) {
    const record = await this.owner(id).describe();
    if (!record) return this.go('/', this.sessions.clear());
    const { billing } = record,
      link = this.link(record.name);
    const started = ['trialing', 'active', 'past_due'].includes(billing.status);
    // Until Stripe's webhook lands, a paid checkout shows as waiting, so nobody pays twice.
    const waiting =
      !started && (await this.checkoutState(billing).catch(() => null)) === 'complete';
    const plan = waiting
      ? markup`<p data-wait><strong>Stripe is confirming your plan.</strong> This page checks again by itself every few seconds.</p>`
      : started
        ? markup`<p>Plan: <strong>${PLAN[billing.status]}</strong>${billing.renews && markup`, renews ${date(billing.renews)}`}${billing.ends && markup`, ends ${date(billing.ends)}`}.</p><form method="post" action="/billing"><button class="quiet">Manage billing or cancel</button></form>`
        : markup`<p>Your link starts taking bookings once your plan starts. It’s ${PRICES.trial} for the trial, then ${this.billing.periods.map((p) => PRICES[p]).join(' or ')}. You can cancel any time.</p><form method="post" action="/checkout">${this.billing.periods.map((p) => markup`<button name="period" value="${p}"${p === 'year' ? '' : markup` class="quiet"`}>Start for ${PRICES.trial}, then ${PRICES[p]}</button>`)}</form>`;
    const notice =
      (url.searchParams.has('welcome') &&
        !waiting &&
        (started
          ? !record.paused &&
            markup`<p><strong>Thanks! Your link is open and taking bookings.</strong></p>`
          : markup`<p><strong>Thanks! Your link opens as soon as Stripe confirms, usually within a minute.</strong></p>`)) ||
      (url.searchParams.get('key') === 'new' &&
        markup`<p><strong>Done. Your old owner key no longer works.</strong></p>`);
    const payments = this.payouts && (await this.paymentsOf(id, record));
    const leave = markup`<details><summary>Delete my account</summary><form method="post" action="/delete"><label>Type <code>${record.name}</code> to delete your link, your bookings and Tim’s access to your calendars <input name="confirm" autocomplete="off" required></label>${record.payments && markup`<p class="fine">Meetings guests already paid for stay on your calendar. Refund them in Stripe first if you won’t be there. Your Stripe account stays yours.</p>`}<button class="quiet">Delete everything</button></form></details><form method="post" action="/signout"><button class="quiet">Sign out</button></form>`;
    return this.page(
      'Your link',
      markup`${notice}<p class="when"><a href="${link}">${link.replace('https://', '')}</a></p>${plan}${started && markup`<form method="post" action="/pause"><input type="hidden" name="paused" value="${record.paused ? '0' : '1'}"><button class="quiet">${record.paused ? 'Start taking bookings again' : 'Pause my link'}</button></form>`}<hr><h2>Your hours</h2>${this.hoursForm(record)}<hr>${payments && markup`${paymentsSection(payments, record.prices, record.settings.lengths)}<hr>`}${calendarsSection(await this.owner(id).calendars(), this.at)}<hr><h2>Your assistant</h2>${this.assistantHelp(record)}<hr>${leave}<script src="/console.js" defer></script>`,
      200,
      {
        mood: started && !record.paused ? 'booked' : 'asking',
        say: 'Hi, ' + record.displayName + '!',
      },
    );
  }
  async checkout(id, period) {
    const record = await this.owner(id).describe();
    // One plan per owner: a second click goes to the plan that already exists.
    if (record.billing.subscription && record.billing.status !== 'canceled') return this.portal(id);
    // A checkout still open is reused, and a paid one waits for its webhook. When Stripe
    // can't say which, no new checkout starts.
    if (record.billing.checkout) {
      const session = await this.billing.session(record.billing.checkout).catch(() => null);
      if (!session || session.status === 'complete') return this.go('/');
      if (session.status === 'open' && session.url) return this.go(session.url);
    }
    const session = await this.billing.checkout(
      id,
      record.email,
      period === 'month' ? 'month' : 'year',
    );
    await this.owner(id).billing({ checkout: session.id });
    return this.go(session.url);
  }
  /** The state of the owner's last checkout at Stripe, or null when there is none. */
  async checkoutState(billing) {
    if (!billing.checkout) return null;
    return (await this.billing.session(billing.checkout)).status;
  }
  async portal(id) {
    const record = await this.owner(id).describe();
    if (!record.billing.customer) return this.go('/');
    return this.go(await this.billing.portal(record.billing.customer));
  }
  async settings(id, form) {
    const settings = checkSettings({
      zone: form.get('zone'),
      days: form.getAll('days'),
      start: form.get('start'),
      end: form.get('end'),
      lengths: form.getAll('lengths'),
    });
    const displayName = String(form.get('displayName') ?? '')
      .trim()
      .slice(0, 80);
    if (!settings || !displayName)
      return this.page(
        'Those hours didn’t work',
        markup`<p>Check the time zone (such as America/New_York), pick at least one day and one length, and make sure the day ends after it starts.</p><p><a href="/">Back</a></p>`,
        400,
        { mood: 'gone' },
      );
    await this.owner(id).update({ settings, displayName });
    return this.go('/');
  }
  /**
   * The owner's Stripe account and whether it can take payments, asked of Stripe each time
   * because that can change there. While Stripe can't say, the last answer stands.
   */
  async paymentsOf(id, { payments }) {
    if (!payments) return {};
    const ready = await this.payouts.ready(payments.account).catch(() => payments.ready);
    if (ready !== payments.ready) await this.owner(id).update({ payments: { ...payments, ready } });
    return { ...payments, ready };
  }
  /** On to Stripe's page. Only the owner's own click makes an account (`create`), never a link. */
  async connectStripe(id, create = false) {
    if (!this.payouts) return this.go('/');
    const record = await this.owner(id).describe();
    if (!record) return this.go('/', this.sessions.clear());
    if (!record.payments && !create) return this.go('/#payments');
    try {
      let { account } = record.payments ?? {};
      if (!account) {
        account = await this.payouts.create(record);
        await this.owner(id).update({ payments: { account, ready: false } });
      }
      return this.go(await this.payouts.page(account));
    } catch (error) {
      console.error('Stripe not connected:', error?.diagnostic ?? error?.name);
      return this.page(
        'Stripe didn’t answer',
        markup`<p>Nothing changed. Please try again in a minute.</p><p><a href="/#payments">Back</a></p>`,
        503,
        { mood: 'gone', say: 'I couldn’t reach Stripe.' },
      );
    }
  }
  async prices(id, form) {
    const record = await this.owner(id).describe();
    // Nothing can have a price before there is somewhere for the money to go.
    if (!record?.payments?.ready) return this.go('/#payments');
    const prices = checkPrices({
      currency: form.get('currency'),
      notice: form.get('notice'),
      amounts: Object.fromEntries(
        record.settings.lengths.map((length) => [length, form.get('price-' + length)]),
      ),
    });
    if (prices.problem)
      return this.page(
        'That price didn’t work',
        markup`<p>${prices.problem}</p><p><a href="/#payments">Back</a></p>`,
        400,
        { mood: 'gone' },
      );
    await this.owner(id).update({ prices });
    return this.go('/#payments');
  }
  async delete(id, form) {
    const record = await this.owner(id).describe();
    if (form.get('confirm') !== record.name) return this.go('/');
    try {
      await this.owner(id).settlePayments();
    } catch (error) {
      console.error('Payments not settled:', error?.diagnostic ?? error?.name);
      return this.page(
        'Not deleted yet',
        markup`<p>A guest’s payment is still open, and Stripe didn’t answer. Nothing was deleted. I’ve paused your link, so nobody else can book. Please try again in a few minutes.</p><p><a href="/">Back</a></p>`,
        503,
        { mood: 'gone', say: 'I couldn’t finish that.' },
      );
    }
    if (record.billing.subscription && record.billing.status !== 'canceled')
      await this.billing.cancel(record.billing.subscription);
    const keep = [];
    for (const subject of await this.owner(id).connectedSubjects())
      if (await this.directory.ownerOfSubject(subject)) keep.push(subject);
    await this.owner(id).erase(keep);
    await this.directory.forget(id);
    return this.withCookie(
      this.page(
        'Account deleted',
        markup`<p>Your link, your bookings and Tim’s access to your calendar are gone.</p>`,
        200,
        { mood: 'gone', say: 'All gone. Thanks for trying me!' },
      ),
      this.sessions.clear(),
    );
  }
  withCookie(response, cookie) {
    response.headers.append('Set-Cookie', cookie);
    return response;
  }
  async webhook(request) {
    const event = await this.billing.event(
      await request.text(),
      request.headers.get('Stripe-Signature'),
    );
    if (!event) return new Response('Bad signature', { status: 400 });
    const change = planChange(event);
    if (change) {
      const id = change.owner || (await this.directory.ownerOfCustomer(change.customer));
      if (id && (await this.owner(id).describe())) {
        if (change.customer) await this.directory.linkCustomer(change.customer, id);
        await this.owner(id).billing(change.state);
      }
    }
    return new Response('ok');
  }
}
