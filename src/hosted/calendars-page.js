import { markup } from '../surfaces/html.js';

const KINDS = { google: 'Google', outlook: 'Microsoft', apple: 'Apple', feed: 'Calendar link' };

/** What went wrong connecting a calendar, and what to do about it, by kind and problem. */
const PROBLEMS = {
  'apple-password':
    'Apple didn’t accept that email and password. Use an app-specific password made at account.apple.com, not the password you sign in with.',
  address: 'That doesn’t look like a calendar link. It should start with webcal:// or https://.',
  'unknown-calendar':
    'Google couldn’t find that calendar for this account. Copy its Calendar ID from Google Calendar, under Settings, Integrate calendar.',
  already: 'I’m already checking that one.',
  consent:
    'Microsoft didn’t give me permission to see when you’re busy. On a work account, your organization’s administrator may need to approve “Ask for a time” first.',
  full: 'That’s as many calendars as I can check. Remove one first.',
  permission:
    'Google didn’t give me permission to see when you’re busy. Please tick the calendar box on Google’s page.',
};
const UNREADABLE = {
  google: 'Google wouldn’t let me read that calendar. Please try again.',
  calendar: 'Google wouldn’t let me read that calendar. Please try again.',
  microsoft: 'Microsoft wouldn’t let me read those calendars. Please try again.',
  apple: 'I couldn’t read every calendar in that Apple account, so I haven’t connected it.',
  feed: 'I couldn’t read a calendar at that link. Check that it opens without signing in.',
};

export function calendarProblem(console, kind, problem) {
  return console.page(
    'Calendar not connected',
    markup`<p>${PROBLEMS[problem] ?? UNREADABLE[kind]}</p><p>Nothing changed. <a href="/#calendars">Back to your calendars</a></p>`,
    400,
    { mood: 'gone', say: 'I couldn’t add that calendar.' },
  );
}

const hidden = (name, value) => markup`<input type="hidden" name="${name}" value="${value}">`;
const remove = (id, label, calendar) =>
  markup`<form method="post" action="/calendars/remove">${hidden('id', id)}${calendar && hidden('calendar', calendar)}<button class="quiet">${label}</button></form>`;

function connection(c, zone) {
  const since =
    c.failing &&
    new Date(c.failing).toLocaleString('en-US', {
      timeZone: zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const fix =
    c.kind === 'feed'
      ? 'Check the link, or remove it.'
      : c.id === 'main'
        ? markup`<a href="/signin">Sign in again</a> to fix it.`
        : 'Add it again below to fix it, or remove it.';
  return markup`<li><p><strong>${c.name}</strong> <span class="fine">${KINDS[c.kind]}${c.id === 'main' && ', where bookings go'}</span></p>${
    since &&
    markup`<p class="failing"><strong>I can’t read this one, since ${since}.</strong> Guests see no times until I can. ${fix}</p>`
  }${
    c.items?.length > 0 &&
    markup`<form method="post" action="/calendars/choose">${hidden('id', c.id)}<fieldset><legend>Calendars that block a time</legend><div class="chips">${c.items.map(
      (i) =>
        markup`<label class="chip"><input type="checkbox" name="on" value="${i.path}"${i.on && markup` checked`}>${i.name || 'Unnamed'}</label>`,
    )}</div></fieldset><button class="quiet">Save these</button></form>`
  }${c.calendars.map((name) => markup`<div class="also"><p>${name}</p>${remove(c.id, 'Remove', name)}</div>`)}${
    c.id !== 'main' && remove(c.id, c.kind === 'feed' ? 'Remove' : 'Disconnect')
  }</li>`;
}

/**
 * "Calendars I check" on the account page: every calendar that can block a time, and the ways to
 * add one. Part of calendar consent, so it lives on the owner's one settings page.
 */
export function calendarsSection(connections, zone, { microsoft } = {}) {
  const accounts = connections.filter((c) => c.kind === 'google').map((c) => c.name);
  return markup`<h2 id="calendars">Calendars I check</h2><p>I offer a time only when you’re free in all of these. I share only that a time is taken, never what it’s for.</p><ul class="calendars">${connections.map((c) => connection(c, zone))}</ul><h3>Add a calendar</h3><details><summary>Another Google account</summary><p>Sign in with the other account. I’ll check its main calendar.</p><form method="post" action="/calendars/google"><button>Continue with Google</button></form></details><details><summary>Another calendar in a Google account</summary><p class="fine">In Google Calendar on the web, open the calendar’s settings and copy its Calendar ID from “Integrate calendar”.</p><form method="post" action="/calendars/calendar"><label>Account <select name="account">${accounts.map((a) => markup`<option>${a}</option>`)}</select></label><label>Calendar ID <input name="calendar" required maxlength="300" autocomplete="off" placeholder="…@group.calendar.google.com"></label><button>Check this calendar</button></form></details>${microsoft && markup`<details><summary>Microsoft calendars</summary><p>For Outlook and Microsoft 365. I’ll see when you’re busy, not what your meetings are about.</p><p class="fine">A work account may need its administrator to approve me first.</p><form method="post" action="/calendars/microsoft"><button>Continue with Microsoft</button></form></details>`}<details><summary>Apple calendars</summary><p>Apple needs a password made just for me. At <a href="https://account.apple.com/account/manage" target="_blank" rel="noopener">account.apple.com</a>, open App-Specific Passwords and make one called “Ask for a time”.</p><p class="fine">That password could also open your iCloud Mail and Contacts. I only ever read your calendars, and I keep it encrypted. You can cancel it at Apple any time. Changing your Apple password cancels it too.</p><form method="post" action="/calendars/apple"><label>Apple Account email <input name="account" type="email" required maxlength="200" autocomplete="off"></label><label>App-specific password <input name="password" type="password" required maxlength="40" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx"></label><button>Connect Apple calendars</button></form></details><details><summary>A calendar link</summary><p>For a calendar you subscribe to, such as a team’s fixtures. Subscriptions kept in iCloud come with your Apple calendars.</p><form method="post" action="/calendars/feed"><label>Link <input name="link" required maxlength="2000" autocomplete="off" placeholder="webcal://"></label><label>What to call it <input name="name" maxlength="60" autocomplete="off"></label><button>Check this calendar</button></form><p class="fine">An all-day event in it closes the whole day, unless it’s marked free.</p></details>`;
}
