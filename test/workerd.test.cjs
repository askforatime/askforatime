// Run with Miniflare installed locally, or set MINIFLARE_MODULE to Wrangler's bundled miniflare.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
let runtime;
try {
  runtime = require(process.env.MINIFLARE_MODULE || 'miniflare');
} catch (error) {
  if (process.env.MINIFLARE_MODULE || error.code !== 'MODULE_NOT_FOUND') throw error;
}

test(
  'workerd sends OAuth forms and accepts busy ranges without forwarding redirects',
  { skip: !runtime },
  async () => {
    const account = 'organizer@example.test',
      outlook = 'outlook@example.test',
      tenant = '12345678-1234-1234-1234-123456789abc';
    const config = {
      OWNER_CONFIG_JSON: JSON.stringify({
        destination: account,
        google: [{ account, calendars: [{ calendar_id: account }] }],
        outlook: [{ mailbox: outlook }],
        feeds: [{ url: 'webcal://feed.example.test/a.ics' }],
      }),
      POLICY_JSON: JSON.stringify({
        owner_zone: 'America/Chicago',
        defaults: {
          weekly_hours: { mon: [['09:00', '17:00']] },
          horizon_days: 30,
          notice_minutes: 0,
          buffer_before_minutes: 0,
          buffer_after_minutes: 0,
        },
        event_types: { intro: { minutes: 30, step_minutes: 30, title: 'Intro' } },
      }),
      OAUTH_CLIENTS_JSON: JSON.stringify({
        google: { client_id: 'google-test', client_secret: 'stub' },
        microsoft: { client_id: 'ms-test', tenant_id: tenant },
      }),
      OAUTH_GRANTS_JSON: JSON.stringify({
        ['google:' + account]: {
          subject: 'g',
          client: 'google-test',
          authority: 'https://oauth2.googleapis.com/token',
          refresh: 'stub',
          scopes: [],
        },
        ['outlook:' + outlook]: {
          subject: 'm',
          client: 'ms-test',
          authority: 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token',
          refresh: 'stub',
          scopes: [],
        },
      }),
    };
    const entry = `import {Providers} from './core/providers.js';
    import {keys} from './core/crypto.js';
    import {Branding} from './core/branding.js';
    import {drawMail} from './core/providers/mail.js';
    export default {async fetch(request,env){
      if(new URL(request.url).pathname==='/mail'){const {row,url}=await request.json();return Response.json(drawMail(row,'confirm',url,new Branding({OWNER_NAME:'Sam'})));}
      const sql={exec(){return {toArray(){return []}}}};
      const instance=new Providers(env,sql,keys(btoa('k'.repeat(32))));
      try{return Response.json(await instance.busy(1800000000000,1800003600000));}
      catch(error){return new Response(error.diagnostic??'unexpected',{status:503});}
    }};`;
    const src = join(__dirname, '..', 'src');
    const modules = [
      'core/providers.js',
      'core/providers/remote.js',
      'core/providers/grants.js',
      'core/providers/availability.js',
      'core/providers/apple.js',
      'core/providers/feed.js',
      'core/providers/outlook.js',
      'core/providers/gmail.js',
      'core/providers/google-calendar.js',
      'core/event-types.js',
      'core/icalendar.js',
      'core/xml.js',
      'core/providers/mail.js',
      'core/providers/resend.js',
      'core/providers/stripe.js',
      'core/payments.js',
      'core/price.js',
      'core/states.js',
      'core/schedule.js',
      'core/guests.js',
      'core/crypto.js',
      'core/branding.js',
      'mail/letter.js',
      'mail/render.js',
      'mail/scenes.js',
      'surfaces/html.js',
    ].map((name) => ({
      type: 'ESModule',
      path: join(src, name),
      contents: readFileSync(join(src, name), 'utf8'),
    }));
    let redirect = false,
      redirectFollowed = false,
      formCalls = 0;
    const { Miniflare, convertV4MiniflareOptions } = runtime;
    const options = {
      compatibilityDate: '2026-09-01',
      cf: false,
      bindings: config,
      modulesRoot: src,
      modules: [
        { type: 'ESModule', path: join(src, 'adapter-entry.js'), contents: entry },
        ...modules,
      ],
      outboundService: async (req) => {
        const url = new URL(req.url),
          host = url.hostname;
        if (host === 'unexpected.example.test') {
          redirectFollowed = true;
          return new Response(null, { status: 403 });
        }
        if (host === 'oauth2.googleapis.com' || host === 'login.microsoftonline.com') {
          formCalls++;
          assert.equal(req.headers.get('Content-Type'), 'application/x-www-form-urlencoded');
          assert.equal(new URLSearchParams(await req.text()).get('grant_type'), 'refresh_token');
          if (redirect && host === 'oauth2.googleapis.com')
            return new Response(null, {
              status: 302,
              headers: { Location: 'https://unexpected.example.test/' },
            });
          return Response.json({ access_token: 'test', expires_in: 3600, token_type: 'Bearer' });
        }
        if (host === 'openidconnect.googleapis.com')
          return Response.json({ email_verified: true, sub: 'g', email: account });
        if (host === 'graph.microsoft.com' && url.pathname === '/v1.0/me')
          return Response.json({ id: 'm', mail: outlook });
        if (host === 'graph.microsoft.com') return Response.json({ value: [] });
        if (host === 'feed.example.test')
          return new Response(
            'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=Europe/Madrid:20270115T090000\nDURATION:PT1H\nEND:VEVENT\nEND:VCALENDAR',
          );
        if (host === 'www.googleapis.com') {
          const { timeMin, timeMax } = await req.json();
          return Response.json({ timeMin, timeMax, calendars: { [account]: { busy: [] } } });
        }
        throw Error('Unexpected mock URL');
      },
    };
    const mf = new Miniflare(
      convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options,
    );
    try {
      const success = await mf.dispatchFetch('https://service.example.test/');
      assert.equal(success.status, 200);
      assert.deepEqual(await success.json(), [[1800000000000, 1800003600000]]);
      assert.equal(formCalls, 2);
      redirect = true;
      const failed = await mf.dispatchFetch('https://service.example.test/');
      assert.equal(failed.status, 503);
      assert.equal(await failed.text(), 'google-refresh/302/redirect');
      assert.equal(redirectFollowed, false);

      // Dates come from the runtime's own Intl, so mail must read the same in workerd as here.
      const { drawMail } = await import('../src/core/providers/mail.js');
      const { Branding } = await import('../src/core/branding.js');
      const url = 'https://service.example.test/manage/x',
        start = Date.parse('2026-12-14T12:00:00Z'),
        row = { start, minutes: 30, guest_zone: 'America/New_York', expires: start - 3600000 };
      const drawn = await mf.dispatchFetch('https://service.example.test/mail', {
        method: 'POST',
        body: JSON.stringify({ row, url }),
      });
      assert.deepEqual(
        await drawn.json(),
        drawMail(row, 'confirm', url, new Branding({ OWNER_NAME: 'Sam' })),
      );
    } finally {
      await mf.dispose();
    }
  },
);
