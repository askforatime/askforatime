import { Payment, refundableUntil, termsNow } from '../core/payments.js';
import { Price, refundTerms } from '../core/price.js';
import { FONTS } from './fonts.js';
import { style as timStyle } from './page-style.js';
import { face, tim } from './tim.js';

import { link, markup, raw } from './html.js';
import {
  PICKER_SCRIPT,
  byDay,
  nextWeek,
  pickerForm,
  pickerStyle,
  stripDays,
  weekStrip,
  zoneLine,
} from './picker.js';
import { CARD, ICON } from './previews.js';

export { link };
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'strict-origin',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};
/** Browsers check where a form leads through its redirects, so a page that pays names Stripe. */
const payingPolicy = headers['Content-Security-Policy'].replace(
  "form-action 'self'",
  "form-action 'self' https://checkout.stripe.com",
);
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
/** "Wed Dec 23 at 3:45 PM Central": a time as a preview's title, which can't know the guest's zone. */
function previewTime(time, zone) {
  const part = (options) =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).formatToParts(time);
  const value = (parts, type) => parts.find((p) => p.type === type).value,
    day = part({ weekday: 'short', month: 'short', day: 'numeric' }),
    clock = part({ hour: 'numeric', minute: '2-digit' }),
    name = value(part({ timeZoneName: 'longGeneric' }), 'timeZoneName');
  return (
    ['weekday', 'month', 'day'].map((type) => value(day, type)).join(' ') +
    ' at ' +
    value(clock, 'hour') +
    ':' +
    value(clock, 'minute') +
    ' ' +
    value(clock, 'dayPeriod') +
    ' ' +
    // "Central Time" is clear without its last word; "India Standard Time" is not.
    (zone === 'UTC' ? zone : name.replace(/^(\w+) Time$/, '$1'))
  );
}
const plainStyle =
  'html{font:1.08rem/1.55 system-ui;color:#171717;background:#fafafa}main{max-width:36rem;margin:5vh auto;padding:1.5rem}h1{font:normal 2.6rem/1.05 Georgia,serif}a{color:inherit}label,select,input,textarea,button{display:block;margin:.6rem 0}select,input,textarea,button{font:inherit;max-width:100%;padding:.55rem .8rem}button{background:#171717;color:white;border:0;cursor:pointer}hr{margin:2rem 0;border:0;border-top:1px solid #aaa}';

/**
 * The human surfaces as HTML: the slot picker, the manage page and their notices.
 * `THEME=tim` (the default) draws them in the Ask for a time brand, with Tim speaking for
 * the calendar; `THEME=plain` keeps the original unbranded pages.
 */
export class Pages {
  /** `origin` is where the pages are served, for the addresses in a link preview. */
  constructor(brand, theme = 'tim', origin, clock = Date.now) {
    this.brand = brand;
    this.origin = origin;
    this.now = clock;
    this.branded = theme !== 'plain';
  }
  /** Markup only the branded pages show. */
  tim(content) {
    return this.branded ? content : '';
  }
  /**
   * What a chat app shows for a link to the page. `preview` (`{ title, say, path }`) is its own
   * title, the line under it and the page's address; without one the page's title stands.
   */
  previewTags(title, preview) {
    const { origin } = this;
    const tag = (name, content) => markup`<meta property="${name}" content="${content}">`;
    return [
      tag('og:type', 'website'),
      tag('og:title', preview?.title ?? title),
      preview && [tag('og:description', preview.say), tag('og:url', origin + preview.path)],
      this.branded && [
        tag('og:site_name', 'Ask for a time'),
        origin && [
          tag('og:image', origin + CARD.path),
          tag('og:image:width', CARD.width),
          tag('og:image:height', CARD.height),
          tag('og:image:alt', CARD.alt),
          markup`<meta name="twitter:card" content="summary_large_image">`,
        ],
        markup`<link rel="apple-touch-icon" href="${ICON.path}">`,
      ],
    ];
  }
  /** The preview of a link that takes bookings: the one time an owner offers, how many, or any. */
  bookingPreview(path, { minutes, slots = [], zone, invited } = {}) {
    const who = this.brand.firstName,
      tims = this.tim(' Tim sorts out the rest.'),
      length = ' · ' + minutes + ' min';
    if (invited && slots.length === 1)
      return {
        path,
        title: previewTime(slots[0], zone) + length + ' with ' + who,
        say: 'Tap to book it.' + tims,
      };
    return {
      path,
      title:
        invited && slots.length
          ? slots.length + ' times with ' + who + length
          : 'Book a time with ' + who,
      say: this.branded ? 'Pick a time and Tim sorts out the rest.' : 'Pick a time that suits you.',
    };
  }
  /**
   * One page. `title` names it in the tab and, on branded pages, above Tim's line; `say` is
   * what Tim says as the heading and `mood` how he looks. Plain pages use `title` alone.
   * `refresh` reloads the page after that many seconds, for a state that settles by itself.
   * `preview` is what a chat app shows for a link to it (see previewTags).
   * `beside` draws a smaller Tim next to his line, to leave room for the page's own work, and
   * `back` (`{ href, label }`) does too, under a link to the page above. `css` is the page's own.
   * `pays` lets its forms lead to Stripe's payment page.
   */
  page(
    title,
    body,
    status = 200,
    { mood = 'asking', say, refresh, preview, back, beside, css = '', pays } = {},
  ) {
    const { owner, privacyUrl, joinUrl } = this.brand;
    const privacy = privacyUrl ? link(privacyUrl, 'Booking privacy') : '';
    const name = markup`<span class="brand">${raw(face)}ask for a time</span>`,
      // noreferrer: whose link a guest came from is nobody else's business.
      wordmark = joinUrl
        ? markup`<a class="join" href="${joinUrl}" rel="noreferrer">${name}<span>Get your own link</span></a>`
        : name;
    const eyebrow = markup`<p class="eyebrow">${owner}${say && markup` · ${title}`}</p>`,
      heading = markup`<h1>${say ?? title}</h1>`;
    const top =
      back || beside
        ? markup`${back && markup`<a class="back" href="${back.href}">‹ ${back.label}</a>`}<div class="top">${raw(tim(mood, 76))}${beside ? markup`<div>${eyebrow}${heading}</div>` : heading}</div>`
        : markup`${raw(tim(mood))}${eyebrow}${heading}`;
    const main = this.branded
      ? markup`<div class="card">${top}${body}</div><footer><span>${privacy}</span>${wordmark}</footer>`
      : markup`<p>${owner}</p><h1>${title}</h1>${body}${privacy && markup`<footer><p>${privacy}</p></footer>`}`;
    const style = raw((this.branded ? timStyle : plainStyle) + css);
    const tab = title + ' · ' + owner;
    return new Response(
      markup`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh && markup`<meta http-equiv="refresh" content="${refresh}">`}<title>${tab}</title>${this.previewTags(tab, preview)}<style>${style}</style><main>${main}</main></html>`
        .text,
      {
        status,
        headers: { ...headers, ...(pays && { 'Content-Security-Policy': payingPolicy }) },
      },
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
   * The slot picker: the days of one week, from day number `from`, then the open times of the day
   * picked, then the guest's details. `current` is when a booking being moved is now. `invited`
   * (`{ email, page }`) shows an owner's invite: only the times they chose, on every day at once,
   * the guest's address filled in, and a way to the full picker when none suit.
   */
  listPage(list) {
    const { minutes, slots, zone, path, week, lastWeek, offer, detectZone } = list,
      { from, current, invited, price, refundNotice } = list,
      managed = current !== undefined,
      open = byDay(slots, zone);
    const pageOf = (to) =>
      path +
      (managed ? '?reschedule=1&week=' : '?week=') +
      to +
      '&zone=' +
      encodeURIComponent(zone);
    const strip =
      !invited &&
      weekStrip({ days: stripDays(from, [...open.keys()]), open, pageOf, week, lastWeek });
    const guestFields = markup`<label>Your email <input type="email" name="email" required maxlength="254" autocomplete="email" value="${invited?.email ?? ''}"></label><label>Additional guest emails (optional) <input type="email" name="additional" multiple maxlength="2048" placeholder="Separate addresses with commas"></label><label>What would you like to discuss? (optional) <textarea name="discussion" rows="3" maxlength="2000"></textarea></label>`;
    const target = managed ? 'Reschedule' : 'Book a meeting';
    const { form, css } = slots.length
      ? pickerForm({
          path,
          offer,
          action: managed ? 'move' : 'book',
          strip,
          open,
          minutes,
          zone,
          details: !managed && guestFields,
          button: price
            ? {
                label: 'Pay ' + price.text + ' and book',
                verb: 'Pay ' + price.text + ' for',
                note: 'You pay on Stripe’s page. ' + refundTerms(refundNotice),
              }
            : { label: target, verb: managed ? 'Move to' : 'Book' },
        })
      : {
          css: '',
          form: invited
            ? markup`<p>None of the chosen times are open any more.</p>`
            : markup`${strip}<p>There are no open times on these days.</p>${week < lastWeek && nextWeek(pageOf(week + 1))}`,
        };
    const { owner, firstName } = this.brand;
    const back = { href: path, label: 'Back to booking' };
    return this.page(
      target + ' · ' + minutes + ' minutes' + (price ? ' · ' + price.text : ''),
      markup`${managed && markup`<p>You're booked for ${timeFormat(zone).format(current)}.</p>`}${invited && markup`<p>${link(invited.page, 'See all of ' + owner + "'s open times")}</p>`}${zoneLine({ zone, week, managed })}${form}${detectZone && markup`<script src="/timezone.js" defer></script>`}${managed && !this.branded && markup`<hr>${link(back.href, back.label)}`}`,
      200,
      {
        mood: slots.length ? 'found' : 'gone',
        say: this.pickerLine({ who: firstName, found: slots.length, managed, invited }),
        beside: true,
        back: managed && back,
        css: pickerStyle + css,
        pays: !!price,
        preview: managed ? undefined : this.bookingPreview(path, { minutes, slots, zone, invited }),
      },
    );
  }
  /** What Tim says over the picker. */
  pickerLine({ who, found, managed, invited }) {
    if (invited) return found ? who + ' picked some times for you.' : 'Those times have all gone.';
    if (!found) return who + ' is booked up this week.';
    return managed ? "Let's find you a new time." : 'I found some times with ' + who + '.';
  }
  /** What happened to the money of a booking that is off, or nothing when none was taken. */
  refundLine(row) {
    const price = Price.of(row)?.text;
    if (row.payment === Payment.Refunding || row.payment === Payment.Refunded)
      return markup`<p>Your ${price} is on its way back. Banks usually take 5 to 10 days to show it.</p>`;
    return (
      row.payment === Payment.Paid &&
      markup`<p>It was too late for a refund, so your ${price} was not returned.</p>`
    );
  }
  /** What a guest who paid gets back if they cancel now. */
  paidLine(row, zone) {
    if (row.payment !== Payment.Paid) return '';
    const until = refundableUntil(row),
      paid = 'You paid ' + Price.of(row).text + '. ';
    return markup`<p class="fine">${paid}${
      until >= this.now()
        ? 'Cancel by ' + timeFormat(zone).format(until) + ' for a full refund.'
        : 'It’s too late for a refund if you cancel.'
    }</p>`;
  }
  /** A held booking its guest confirms by paying for it. */
  payment(row, path, zone) {
    const price = Price.of(row).text,
      asker = row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant',
      until = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }).format(row.expires),
      terms = termsNow(row, this.now());
    return this.page(
      'Pay for your ' + row.minutes + '-minute meeting',
      markup`<p>${row.channel !== 'web' && asker + ' asked for this time for you. '}Nothing is scheduled until you pay. The time is held until ${until}.</p><p class="when">${timeFormat(zone).format(row.start)}</p><form method="post" action="${path}"><input type="hidden" name="action" value="pay"><button>Pay ${price} and book</button></form><p class="fine">You pay on Stripe’s page. ${terms}</p><form method="post" action="${path}"><input type="hidden" name="action" value="cancel"><button class="quiet">${row.channel === 'web' ? 'Never mind' : 'Decline'}</button></form>`,
      200,
      {
        mood: 'asking',
        say:
          row.channel === 'web' ? 'I’m holding this time for you.' : 'Is this time good for you?',
        pays: true,
      },
    );
  }
  management(row, path, zone, slug) {
    if (row.state === 'cancelled')
      return this.page(
        'Booking canceled',
        markup`<p>This meeting has been removed from the calendar.</p>${this.refundLine(row)}`,
        200,
        { mood: 'asking', say: "All done. It's off the calendar." },
      );
    if (row.state === 'conflict')
      return this.page(
        'This time is no longer available',
        markup`${this.refundLine(row)}${link('/' + slug, 'Choose another time')}`,
        409,
        { mood: 'gone', say: 'Oh no, someone just took that time.' },
      );
    if (row.state === 'expired')
      return this.page(
        'This request was not confirmed in time',
        markup`<p>The time was released.</p>${this.refundLine(row)}${link('/' + slug, 'Choose a time')}`,
        410,
        { mood: 'gone', say: 'That request ran out of time.' },
      );
    const when = timeFormat(zone).format(row.start);
    if (row.state === 'held' && row.payment) return this.payment(row, path, zone);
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
      markup`<p class="when">${when}</p>${aside}${this.paidLine(row, zone)}<p>${link(row.meet, 'Join Google Meet')}</p><p>${link(path + '?reschedule=1', 'Reschedule')}</p><form method="post" action="${path}"><input type="hidden" name="action" value="cancel"><button class="quiet">Cancel this booking</button></form>`,
      200,
      { mood: 'booked', say: "You're booked!" },
    );
  }

  pickerScript() {
    return this.script(PICKER_SCRIPT);
  }
  timezoneScript() {
    return this.script(
      "const input=document.querySelector('[name=zone]');const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;const url=new URL(location.href);if(input&&zone&&input.value!==zone&&!url.searchParams.has('zone')){url.searchParams.set('zone',zone);location.replace(url.href);}",
    );
  }
  script(script) {
    return new Response(script, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
}
