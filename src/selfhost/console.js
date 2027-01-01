import { calendarsSection } from '../hosted/calendars-page.js';
import { Console } from '../hosted/console.js';
import { zoneOf } from '../hosted/owner.js';
import { markup } from '../surfaces/html.js';

/** The one owner's id, and what a setup session names. */
export const OWNER = 'owner';
/** What a check of the owner's Google app found. */
export const Check = { Ok: 'ok', ApiOff: 'api-off', Failed: 'failed' };

const GOOGLE = 'https://console.cloud.google.com';
const ENABLE = GOOGLE + '/flows/enableapi?apiid=calendar-json.googleapis.com,gmail.googleapis.com';
const AUDIENCE = GOOGLE + '/auth/audience';
const GUIDE = 'https://askforatime.com/guides/self-host/';
/** The hosted pages that a self-hosted link has too. Everything else there is about the service. */
const SHARED =
  /^(GET \/(console\.js|calendars(\/.*)?|signin|auth\/(google|microsoft))|POST \/(signout|settings|pause|key|calendars\/.+))$/;

const out = (href, label) => markup`<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
const step = (n) => 'Step ' + n + ' of 3';

/**
 * The setup page of a self-hosted link, at /setup: the setup code, the owner's Google app, then
 * sign-in. After that it is the owner's page for hours and calendars, drawn by the same code as
 * the hosted service's account page.
 *
 * Two things open it: the setup code, and signing in with the Google account it was set up with.
 *
 * @param parts.me the SelfHostedOwner.
 */
export class SetupConsole extends Console {
  constructor({ me, ...parts }) {
    super(parts);
    this.me = me;
    this.scopes = me.scopes;
  }
  async answer(request, url) {
    const route = request.method + ' ' + url.pathname;
    if (request.method === 'POST' && request.headers.get('Origin') !== this.origin)
      return this.page('Something went wrong', '', 403, { mood: 'gone' });
    if (route === 'POST /code') return this.enter(request);
    if (route === 'GET /signin' && !this.google) return this.go('/');
    const inside = !!(await this.sessions.owner(request));
    if (route === 'GET /')
      return inside ? this.home(OWNER, url) : this.door(url.searchParams.get('code') ?? '');
    if (SHARED.test(route)) return super.answer(request, url);
    if (!inside) return this.go('/');
    if (route === 'GET /app') return this.appPage(url.searchParams.has('moved'));
    if (route === 'POST /app') return this.saveApp(await request.formData());
    if (route === 'POST /connect' && this.google)
      return this.signIn('', zoneOf((await request.formData()).get('zone')));
    if (route === 'POST /check' && this.me.record) {
      await this.me.check();
      return this.go('/');
    }
    return this.page('Page not found', '', 404, { mood: 'gone' });
  }

  /** What someone who is not signed in sees: Google once the link is set up, else the code. */
  door(code = '', message = '') {
    const { me } = this,
      isSetUp = !!me.record;
    if (!isSetUp && (!me.code || me.weakCode))
      return this.page(
        'Setup code needed',
        markup`<p>${me.weakCode ? 'Your setup code is too short to keep others out. Use at least 12 characters.' : 'Give me a setup code first, so that nobody else can claim this link.'}</p><p>On Cloudflare, open your Worker’s Settings, then Variables and Secrets, and add a secret named <code>SETUP_CODE</code>. Any long password works. Then reload this page.</p><p><a href="${GUIDE}">The setup guide</a></p>`,
        200,
        { mood: 'gone', say: 'I can’t tell if it’s you.' },
      );
    const form = markup`<form method="post" action="${this.at('/code')}"><label>Setup code <input name="code" value="${code}" type="${code ? 'text' : 'password'}" required maxlength="200" autocomplete="off"></label><button${isSetUp && markup` class="quiet"`}>${isSetUp ? 'Open with the code' : 'Let’s start'}</button></form>`;
    if (isSetUp)
      return this.page(
        'Your link',
        markup`${message && markup`<p><strong>${message}</strong></p>`}<form method="get" action="${this.at('/signin')}"><button>Continue with Google</button></form><p class="fine">Use the account your bookings go to.</p>${me.code && markup`<details><summary>Google isn’t working?</summary>${form}</details>`}`,
        200,
        { mood: 'asking', say: 'Is it you?' },
      );
    return this.page(
      'Set up your link',
      markup`${message && markup`<p><strong>${message}</strong></p>`}<p>I need a Google app, your sign-in and your hours, and I’ll show you each step. First, the setup code: it’s in the server’s log, or the one you chose when you deployed.</p>${form}`,
      200,
      { mood: 'asking', say: 'Hi, I’m Tim. Let’s get you a link.' },
    );
  }
  async enter(request) {
    const form = await request.formData();
    const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await this.me.opens(form.get('code'), address)))
      return this.door('', 'That isn’t the setup code. After ten tries, wait 15 minutes.');
    // Whoever holds the code says where the link lives, by opening this page there.
    const moved = this.me.moveTo(this.origin);
    return this.go(moved && this.google ? '/app?moved=1' : '/', await this.sessions.cookie(OWNER));
  }

  /** Step 1: the owner's own Google app, with the address it must allow ready to copy. */
  appPage(moved = false, message = '') {
    const { record } = this.me;
    const address = this.origin + '/setup/auth/google';
    const copy = markup`<code class="key" id="address">${address}</code><button type="button" class="quiet" data-copy="address" hidden>Copy</button>`;
    const fields = markup`<form method="post" action="${this.at('/app')}" enctype="multipart/form-data"><label>The file Google gave you <input type="file" name="file" accept=".json,application/json"></label><details><summary>Or paste the two values</summary><label>Client ID <input name="id" maxlength="200" autocomplete="off" placeholder="….apps.googleusercontent.com"></label><label>Client secret <input name="secret" type="password" maxlength="200" autocomplete="off"></label></details><button>Save my Google app</button></form>`;
    const note = message && markup`<p><strong>${message}</strong></p>`;
    if (moved)
      return this.page(
        'New address',
        markup`${note}<p>Your link lives here now, and your old one leads here. One thing is left: in ${out(GOOGLE + '/auth/clients', 'your Google app')}, open the client and add this under Authorized redirect URIs.</p>${copy}<form method="get" action="${this.at('/')}"><button>Done</button></form><script src="${this.at('/console.js')}" defer></script>`,
        200,
        { mood: 'found', say: 'We’ve moved!' },
      );
    return this.page(
      record ? 'Your Google app' : step(1),
      markup`${note}<p>Google lets me see your calendar only through an app. This one is yours alone, so nobody else, not even my makers, can reach your calendar.</p><ol class="steps"><li>${out(GOOGLE + '/projectcreate', 'Make a project')}. Any name works. Keep it chosen at the top of every Google page below.</li><li>${out(ENABLE, 'Turn on the Calendar and Gmail APIs')} for it.</li><li>${out(GOOGLE + '/auth/overview', 'Name your app')}. Under Audience, choose <strong>External</strong>.</li><li>${out(AUDIENCE, 'Open Audience')}, press <strong>Publish app</strong> and confirm. It must say <strong>In production</strong>, or Google blocks your sign-in. You don’t need Google to verify it.</li><li>${out(GOOGLE + '/auth/clients/create', 'Create a client')} of type <strong>Web application</strong>. Under Authorized redirect URIs, add:${copy}</li><li>Press <strong>Create</strong>, then <strong>Download JSON</strong>. Google shows the secret only this once.</li></ol>${fields}<script src="${this.at('/console.js')}" defer></script>`,
      message ? 400 : 200,
      {
        mood: 'asking',
        say: record ? 'Your Google app' : 'First, a Google app of your own.',
        ...(record && { back: { href: this.at('/'), label: 'Your link' } }),
        css: '.steps{padding-left:1.4rem}.steps li{margin:.7rem 0}.steps code.key{font-size:.9rem}.steps button{width:auto;min-height:44px;margin:.6rem 0 0;padding:0 1.25rem}input::file-selector-button{margin:0 .8rem 0 0;padding:.3rem .8rem;font:800 .95rem Nunito,sans-serif;color:#1F2340;background:#FFC83D;border:3px solid #1F2340;border-radius:10px;cursor:pointer}',
      },
    );
  }
  async saveApp(form) {
    let id = String(form.get('id') ?? '').trim(),
      secret = String(form.get('secret') ?? '').trim();
    const file = form.get('file');
    if (file?.size) {
      if (file.size > 20000) return this.appPage(false, 'That isn’t the file from Google.');
      let app;
      try {
        app = JSON.parse(await file.text());
      } catch {
        return this.appPage(false, 'That isn’t the file from Google.');
      }
      if (app?.installed)
        return this.appPage(
          false,
          'That client is a Desktop app. Create one of type Web application.',
        );
      const listed = app?.web?.redirect_uris ?? [];
      if (app?.web && !listed.includes(this.origin + '/setup/auth/google'))
        return this.appPage(
          false,
          'That client doesn’t list the address below under Authorized redirect URIs. Add it at Google, then download the file again or paste the two values.',
        );
      id = String(app?.web?.client_id ?? '');
      secret = String(app?.web?.client_secret ?? '');
    }
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id) || !/^\S{10,200}$/.test(secret))
      return this.appPage(false, 'I need the file from Google, or both the client ID and secret.');
    await this.me.saveGoogleClient(id, secret);
    return this.go('/');
  }

  /** Step 2: the account bookings go to. */
  connectPage() {
    return this.page(
      step(2),
      markup`<p>Sign in with the Google account your meetings go to. Guests get their emails from its address.</p><p>Google will say it hasn’t verified your app. That’s expected, because you just made it: choose <strong>Advanced</strong>, then <strong>Go to</strong> your app’s name, and tick every box.</p><form method="post" action="${this.at('/connect')}"><input type="hidden" name="zone"><button>Continue with Google</button></form><h2>Did Google block you?</h2><ul class="steps"><li><strong>“Access blocked”</strong> or <code>access_denied</code>: your app is still in testing. ${out(AUDIENCE, 'Open Audience')} with your app’s project chosen at the top, press <strong>Publish app</strong> and confirm. Once it says <strong>In production</strong>, come back and continue.</li><li><code>org_internal</code>: your app is only for your company’s accounts. On the same page, change it to <strong>External</strong>, then press <strong>Publish app</strong>.</li><li><code>admin_policy_enforced</code>: your company’s Google administrator has to allow the app, or use another account.</li><li><code>redirect_uri_mismatch</code>: a new app can take a few minutes to start working. If it keeps saying so, <a href="${this.at('/app')}">check your Google app</a>.</li></ul><script src="${this.at('/console.js')}" defer></script>`,
      200,
      {
        mood: 'found',
        say: 'Now, your calendar.',
        css: 'form+h2{margin-top:2rem}.steps{padding-left:1.4rem}.steps li{margin:.7rem 0}',
      },
    );
  }
  async callback(request, url) {
    if (!this.google) return this.go('/');
    try {
      return await super.callback(request, url);
    } catch (error) {
      if (!error?.diagnostic) throw error;
      console.error('Setup sign-in failed:', error.diagnostic);
      return this.page(
        'Google said no',
        markup`<p>Google didn’t accept your app’s ID and secret, or didn’t answer. Try once more. If it happens again, <a href="${this.at('/app')}">save your Google app again</a>.</p><p><a href="${this.at('/')}">Try again</a></p>`,
        400,
        { mood: 'gone', say: 'That didn’t work.' },
      );
    }
  }
  /** The account that set the link up signs in. A first account needs the setup code before it. */
  async arrive(request, who, { zone }, clear) {
    const { record } = this.me;
    if (record && record.subject !== who.subject)
      return this.withCookie(this.door('', 'This link belongs to another Google account.'), clear);
    if (!record && !(await this.sessions.owner(request))) return this.go('/', clear);
    if (!who.refresh && !record) return this.withCookie(this.connectPage(), clear);
    await this.me.signIn({ zone: decodeURIComponent(zone ?? ''), ...who });
    await this.me.check();
    return this.go(record ? '/' : '/?welcome=1', [clear, await this.sessions.cookie(OWNER)]);
  }

  /** What to do about a check that failed, or nothing. */
  trouble() {
    const { calendar, mail } = this.me.checks;
    const bad = [calendar, mail].filter((c) => c && c !== Check.Ok);
    if (!bad.length) return '';
    const which = [
      calendar && calendar !== Check.Ok && 'Calendar',
      mail && mail !== Check.Ok && 'Gmail',
    ]
      .filter(Boolean)
      .join(' and ');
    return markup`<p><strong>${
      bad.includes(Check.ApiOff)
        ? 'Google’s ' + which + (bad.length > 1 ? ' APIs are' : ' API is') + ' off for your app.'
        : 'I couldn’t reach Google’s ' + which + '.'
    }</strong> ${out(ENABLE, 'Turn it on')}, wait a minute, then check again. Bookings won’t work until then.</p><form method="post" action="${this.at('/check')}"><button>Check again</button></form><hr>`;
  }
  async home(id, url) {
    const { me } = this,
      { record } = me;
    if (!this.google) return this.appPage();
    if (!record) return this.connectPage();
    const trouble = this.trouble(),
      isNew = url.searchParams.has('welcome'),
      name = this.origin.replace(/^https?:\/\//, '');
    const hours = me.env.POLICY_JSON
      ? markup`<p>Your hours and meetings come from <code>POLICY_JSON</code>, in this deployment’s settings.</p>`
      : this.hoursForm(record);
    return this.page(
      isNew ? step(3) : 'Your link',
      markup`${trouble}<p class="when"><a href="${this.origin}/">${name}</a></p>${
        isNew &&
        !trouble &&
        markup`<p><strong>Your link is open.</strong> Check your hours, then book yourself a time from another address to see it work.</p>`
      }<form method="post" action="${this.at('/pause')}"><input type="hidden" name="paused" value="${record.paused ? '0' : '1'}"><button class="quiet">${record.paused ? 'Start taking bookings again' : 'Pause my link'}</button></form><hr><h2>Your hours</h2>${hours}<hr>${calendarsSection(await this.me.calendars(), this.at)}<hr><h2>Your assistant</h2>${this.assistantHelp(record)}<hr><p><a href="${this.at('/app')}">Your Google app</a></p><form method="post" action="${this.at('/signout')}"><button class="quiet">Sign out</button></form><script src="${this.at('/console.js')}" defer></script>`,
      200,
      {
        mood: trouble ? 'gone' : record.paused ? 'asking' : 'booked',
        say: trouble
          ? 'Almost there.'
          : isNew
            ? 'You’re all set, ' + record.displayName + '!'
            : 'Hi, ' + record.displayName + '!',
      },
    );
  }
}
