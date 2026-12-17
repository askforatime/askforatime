import { FONTS } from './fonts.js';
import { face, style as timStyle, tim } from './tim.js';

const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const link = (href, label) => '<a href="' + esc(href) + '">' + esc(label) + '</a>';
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
  tim(html) {
    return this.branded ? html : '';
  }
  /**
   * One page. `title` names it in the tab and, on branded pages, above Tim's line; `say` is
   * what Tim says as the heading and `mood` how he looks. Plain pages use `title` alone.
   */
  page(title, body, status = 200, { mood = 'asking', say } = {}) {
    const { owner, privacyUrl } = this.brand;
    const privacy = privacyUrl ? link(privacyUrl, 'Booking privacy') : '';
    const main = this.branded
      ? '<div class="card">' +
        tim(mood) +
        '<p class="eyebrow">' +
        esc(owner) +
        (say ? ' · ' + esc(title) : '') +
        '</p><h1>' +
        esc(say ?? title) +
        '</h1>' +
        body +
        '</div><footer><span>' +
        privacy +
        '</span><span class="brand">' +
        face +
        'ask for a time</span></footer>'
      : '<p>' +
        esc(owner) +
        '</p><h1>' +
        esc(title) +
        '</h1>' +
        body +
        (privacy ? '<footer><p>' + privacy + '</p></footer>' : '');
    return new Response(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
        esc(title) +
        ' · ' +
        esc(owner) +
        '</title><style>' +
        (this.branded ? timStyle : plainStyle) +
        '</style><main>' +
        main +
        '</main></html>',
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
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  }
  redirect(href) {
    return new Response(null, { status: 303, headers: { ...headers, Location: href } });
  }
  listPage({ minutes, slots, zone, path, week, lastWeek, offer, managed, detectZone }) {
    const nav = [],
      format = timeFormat(zone);
    const paging = path + (managed ? '?reschedule=1&week=' : '?week=');
    if (week > 0)
      nav.push(link(paging + (week - 1) + '&zone=' + encodeURIComponent(zone), 'Previous week'));
    if (week < lastWeek)
      nav.push(link(paging + (week + 1) + '&zone=' + encodeURIComponent(zone), 'Next week'));
    const zoneForm =
      '<form method="get" class="zone">' +
      (managed ? '<input type="hidden" name="reschedule" value="1">' : '') +
      '<label>Time zone <input name="zone" value="' +
      esc(zone) +
      '" required maxlength="80" placeholder="' +
      esc(this.brand.zone) +
      '"></label><input type="hidden" name="week" value="' +
      week +
      '"><button>Show times</button></form>';
    const target = managed ? 'Reschedule' : 'Book a meeting';
    const form = slots.length
      ? '<form method="post" action="' +
        esc(path) +
        '"><input type="hidden" name="offer" value="' +
        esc(offer) +
        '"><input type="hidden" name="action" value="' +
        (managed ? 'move' : 'book') +
        '"><label>Available times <select name="start" required>' +
        slots
          .map((t) => '<option value="' + t + '">' + esc(format.format(t)) + '</option>')
          .join('') +
        '</select></label>' +
        (managed
          ? ''
          : '<label>Your email <input type="email" name="email" required maxlength="254" autocomplete="email"></label><label>Additional guest emails (optional) <input type="email" name="additional" multiple maxlength="2048" placeholder="Separate addresses with commas"></label><label>What would you like to discuss? (optional) <textarea name="discussion" rows="3" maxlength="2000"></textarea></label>') +
        '<button>' +
        target +
        '</button></form>'
      : '<p>No available times this week.</p>';
    const owner = this.brand.owner;
    const say = slots.length
      ? managed
        ? "Let's find you a new time."
        : 'I found some times with ' + owner + '.'
      : owner + ' is booked up this week.';
    return this.page(
      target + ' · ' + minutes + ' minutes',
      (slots.length
        ? this.tim("<p>Pick one and I'll sort out the rest.</p>")
        : this.tim('<p>Try another week, or another time zone.</p>')) +
        zoneForm +
        form +
        (detectZone ? '<script src="/timezone.js" defer></script>' : '') +
        '<p>' +
        nav.join(' · ') +
        '</p>' +
        (managed ? '<hr>' + link(path, 'Back to booking') : ''),
      200,
      { mood: slots.length ? 'found' : 'gone', say },
    );
  }
  management(row, path, zone, slug) {
    if (row.state === 'cancelled')
      return this.page(
        'Booking canceled',
        '<p>This meeting has been removed from the calendar.</p>',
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
        '<p>The time was released.</p>' + link('/' + slug, 'Choose a time'),
        410,
        { mood: 'gone', say: 'That request ran out of time.' },
      );
    if (row.state === 'held')
      return this.page(
        'Confirm your ' + row.minutes + '-minute meeting',
        '<p>' +
          esc(row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant') +
          ' asked to book this time for you. Nothing is scheduled until you confirm.</p><p class="when">' +
          esc(timeFormat(zone).format(row.start)) +
          '</p><form method="post" action="' +
          esc(path) +
          '"><input type="hidden" name="action" value="confirm"><button>Confirm this booking</button></form><form method="post" action="' +
          esc(path) +
          '"><input type="hidden" name="action" value="cancel"><button class="quiet">Decline</button></form>',
        200,
        { mood: 'asking', say: 'Is this time good for you?' },
      );
    if (row.state !== 'confirmed')
      return this.page(
        'Booking change in progress',
        '<p>' + link(path, 'Check booking status') + '</p>',
        202,
        { mood: 'checking', say: "Hang on, I'm updating the calendar." },
      );
    return this.page(
      'Your ' + row.minutes + '-minute meeting',
      '<p class="when">' +
        esc(timeFormat(zone).format(row.start)) +
        '</p>' +
        this.tim('<p>Something came up? No hard feelings. I can move it or call it off.</p>') +
        '<p>' +
        link(row.meet, 'Join Google Meet') +
        '</p><p>' +
        link(path + '?reschedule=1', 'Reschedule') +
        '</p><form method="post" action="' +
        esc(path) +
        '"><input type="hidden" name="action" value="cancel"><button class="quiet">Cancel this booking</button></form>',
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
