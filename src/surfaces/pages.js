import { FONTS } from './fonts.js';
import { face, style as timStyle, tim } from './tim.js';

import { link, markup, raw } from './html.js';

export { link };
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'strict-origin',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};
function timeFormat(zone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  });
}
const plainStyle =
  'html{font:1.08rem/1.55 system-ui;color:#171717;background:#fafafa}main{max-width:36rem;margin:5vh auto;padding:1.5rem}h1{font:normal 2.6rem/1.05 Georgia,serif}a{color:inherit}label,select,input,textarea,button{display:block;margin:.6rem 0}select,input,textarea,button{font:inherit;max-width:100%;padding:.55rem .8rem}button{background:#171717;color:white;border:0;cursor:pointer}hr{margin:2rem 0;border:0;border-top:1px solid #aaa}';

/**
 * The human surfaces as HTML: the slot picker, the manage page and their notices.
 * `THEME=tim` (the default) draws them in the Ask for a time brand, with Tim speaking for
 * the calendar; `THEME=plain` keeps the original unbranded pages.
 */
export class Pages {
  constructor(brand, theme = 'tim') {
    this.brand = brand;
    this.branded = theme !== 'plain';
  }
  /** Markup only the branded pages show. */
  tim(content) {
    return this.branded ? content : '';
  }
  /**
   * One page. `title` names it in the tab and, on branded pages, above Tim's line; `say` is
   * what Tim says as the heading and `mood` how he looks. Plain pages use `title` alone.
   * `refresh` reloads the page after that many seconds, for a state that settles by itself.
   */
  page(title, body, status = 200, { mood = 'asking', say, refresh } = {}) {
    const { owner, privacyUrl } = this.brand;
    const privacy = privacyUrl ? link(privacyUrl, 'Booking privacy') : '';
    const main = this.branded
      ? markup`<div class="card">${raw(tim(mood))}<p class="eyebrow">${owner}${say && markup` · ${title}`}</p><h1>${say ?? title}</h1>${body}</div><footer><span>${privacy}</span><span class="brand">${raw(face)}ask for a time</span></footer>`
      : markup`<p>${owner}</p><h1>${title}</h1>${body}${privacy && markup`<footer><p>${privacy}</p></footer>`}`;
    const style = raw(this.branded ? timStyle : plainStyle);
    return new Response(
      markup`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh && markup`<meta http-equiv="refresh" content="${refresh}">`}<title>${title} · ${owner}</title><style>${style}</style><main>${main}</main></html>`
        .text,
      { status, headers },
    );
  }
  /** The brand fonts, served from the Worker so no font host sees a guest's request. */
  font(name) {
    const data = FONTS[name];
    if (!data) return null;
    return new Response(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      {
        headers: {
          'Content-Type': 'font/woff2',
          'Cache-Control': 'public, max-age=604800',
          // Mail clients load the fonts from outside any page of ours.
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  }
  redirect(href) {
    return new Response(null, { status: 303, headers: { ...headers, Location: href } });
  }
  /**
   * The slot picker. `invited` (`{ email, page }`) shows an owner's invite: only the times they
   * chose, the guest's address filled in, and a way to the full picker when none suit.
   */
  listPage({ minutes, slots, zone, path, week, lastWeek, offer, managed, detectZone, invited }) {
    const nav = [],
      format = timeFormat(zone);
    const paging = path + (managed ? '?reschedule=1&week=' : '?week=');
    if (week > 0)
      nav.push(link(paging + (week - 1) + '&zone=' + encodeURIComponent(zone), 'Previous week'));
    if (week < lastWeek)
      nav.push(link(paging + (week + 1) + '&zone=' + encodeURIComponent(zone), 'Next week'));
    const zoneForm = markup`<form method="get" class="zone">${managed && markup`<input type="hidden" name="reschedule" value="1">`}<label>Time zone <input name="zone" value="${zone}" required maxlength="80" placeholder="${this.brand.zone}"></label><input type="hidden" name="week" value="${week}"><button>Show times</button></form>`;
    const target = managed ? 'Reschedule' : 'Book a meeting';
    const guestFields = markup`<label>Your email <input type="email" name="email" required maxlength="254" autocomplete="email" value="${invited?.email ?? ''}"></label><label>Additional guest emails (optional) <input type="email" name="additional" multiple maxlength="2048" placeholder="Separate addresses with commas"></label><label>What would you like to discuss? (optional) <textarea name="discussion" rows="3" maxlength="2000"></textarea></label>`;
    const options = slots.map((t) => markup`<option value="${t}">${format.format(t)}</option>`);
    const form = slots.length
      ? markup`<form method="post" action="${path}"><input type="hidden" name="offer" value="${offer}"><input type="hidden" name="action" value="${managed ? 'move' : 'book'}"><label>Available times <select name="start" required>${options}</select></label>${!managed && guestFields}<button>${target}</button></form>`
      : invited
        ? markup`<p>None of the chosen times are open any more.</p>`
        : markup`<p>No available times this week.</p>`;
    const owner = this.brand.owner;
    const say = invited
      ? slots.length
        ? owner + ' picked some times for you.'
        : 'Those times have all been taken.'
      : slots.length
        ? managed
          ? "Let's find you a new time."
          : 'I found some times with ' + owner + '.'
        : owner + ' is booked up this week.';
    const nudge = invited
      ? markup`<p>${slots.length ? "Pick one and I'll sort out the rest. " : ''}${link(invited.page, 'See all of ' + owner + "'s open times")}</p>`
      : slots.length
        ? markup`<p>Pick one and I'll sort out the rest.</p>`
        : markup`<p>Try another week, or another time zone.</p>`;
    const pager = nav.map((item, i) => (i ? markup` · ${item}` : item));
    return this.page(
      target + ' · ' + minutes + ' minutes',
      markup`${invited ? nudge : this.tim(nudge)}${zoneForm}${form}${detectZone && markup`<script src="/timezone.js" defer></script>`}<p>${pager}</p>${managed && markup`<hr>${link(path, 'Back to booking')}`}`,
      200,
      { mood: slots.length ? 'found' : 'gone', say },
    );
  }
  management(row, path, zone, slug) {
    if (row.state === 'cancelled')
      return this.page(
        'Booking canceled',
        markup`<p>This meeting has been removed from the calendar.</p>`,
        200,
        { mood: 'asking', say: "All done. It's off the calendar." },
      );
    if (row.state === 'conflict')
      return this.page(
        'This time is no longer available',
        link('/' + slug, 'Choose another time'),
        409,
        { mood: 'gone', say: 'Oh no, someone just took that time.' },
      );
    if (row.state === 'expired')
      return this.page(
        'This request was not confirmed in time',
        markup`<p>The time was released.</p>${link('/' + slug, 'Choose a time')}`,
        410,
        { mood: 'gone', say: 'That request ran out of time.' },
      );
    const when = timeFormat(zone).format(row.start);
    if (row.state === 'held') {
      const asker = row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant';
      return this.page(
        'Confirm your ' + row.minutes + '-minute meeting',
        markup`<p>${asker} asked to book this time for you. Nothing is scheduled until you confirm.</p><p class="when">${when}</p><form method="post" action="${path}"><input type="hidden" name="action" value="confirm"><button>Confirm this booking</button></form><form method="post" action="${path}"><input type="hidden" name="action" value="cancel"><button class="quiet">Decline</button></form>`,
        200,
        { mood: 'asking', say: 'Is this time good for you?' },
      );
    }
    if (row.state !== 'confirmed')
      return this.page(
        'Booking change in progress',
        markup`<p>${link(path, 'Check booking status')}</p>`,
        202,
        // Google makes the Meet link in a few seconds; the guest shouldn't have to click.
        { mood: 'checking', say: "Hang on, I'm updating the calendar.", refresh: 3 },
      );
    const aside = this.tim(
      markup`<p>Something came up? No hard feelings. I can move it or call it off.</p>`,
    );
    return this.page(
      'Your ' + row.minutes + '-minute meeting',
      markup`<p class="when">${when}</p>${aside}<p>${link(row.meet, 'Join Google Meet')}</p><p>${link(path + '?reschedule=1', 'Reschedule')}</p><form method="post" action="${path}"><input type="hidden" name="action" value="cancel"><button class="quiet">Cancel this booking</button></form>`,
      200,
      { mood: 'booked', say: "You're booked!" },
    );
  }

  timezoneScript() {
    const script =
      "const input=document.querySelector('input[name=zone]');const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;const url=new URL(location.href);if(input&&zone&&input.value!==zone&&!url.searchParams.has('zone')){url.searchParams.set('zone',zone);location.replace(url.href);}";
    return new Response(script, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
}
