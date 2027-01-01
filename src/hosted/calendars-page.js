import { markup, raw } from '../surfaces/html.js';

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
const PRIVATE = 'I share only that a time is taken, never what it’s for.';

export function calendarProblem(console, kind, problem) {
  return console.page(
    'Calendar not connected',
    markup`<p>${PROBLEMS[problem] ?? UNREADABLE[kind]}</p><p>Nothing changed. <a href="${console.at('/calendars')}">Back to your calendars</a></p>`,
    400,
    { mood: 'gone', say: 'I couldn’t add that calendar.' },
  );
}

const icon = (path) =>
  raw(
    `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="${path}" fill="none" stroke="#1F2340" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  );
const DOWN = icon('M4 7l6 6 6-6'),
  NEXT = icon('M7 4l6 6-6 6');
const hidden = (name, value) => markup`<input type="hidden" name="${name}" value="${value}">`;

const listed = new Intl.ListFormat('en-GB');
/** "Family, Home and Work", or the first three and how many more. */
const named = (names) =>
  names.length < 4
    ? listed.format(names)
    : names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more';

/** A connection's calendars, each with whether it is checked, in an order that is easy to scan. */
function rowsOf(c) {
  if (c.kind === 'feed') return [{ name: c.name, on: true }];
  if (c.kind === 'google')
    return [
      { name: 'Main calendar', on: true, main: true },
      ...c.calendars.map((name) => ({ name, on: true })),
    ];
  return c.items
    .map((i) => ({ ...i, name: i.name || 'Unnamed' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** The one line that stands for a connection while it is closed. */
export function summaryOf(c) {
  const rows = rowsOf(c),
    on = rows.filter((r) => r.on);
  if (c.kind === 'feed') return 'Checking this one';
  if (c.id === 'main' && rows.length === 1) return 'Main calendar. Bookings go here.';
  // Google's calendars go by their long IDs, which say little here.
  if (c.kind === 'google')
    return (
      'Checking the main calendar' + (rows.length > 1 ? ' and ' + (rows.length - 1) + ' more' : '')
    );
  if (!on.length) return 'Not checking any of ' + rows.length;
  const some =
    on.length < rows.length
      ? on.length + ' of ' + rows.length
      : rows.length > 1
        ? 'all ' + rows.length
        : '1 of 1';
  return 'Checking ' + some + ': ' + named(on.map((r) => r.name));
}
/** A connection as Tim names it in a sentence: "your Apple calendars". */
const spoken = (c) =>
  c.kind === 'feed'
    ? '“' + c.name + '”'
    : 'your ' + KINDS[c.kind] + ' calendar' + (rowsOf(c).length === 1 ? '' : 's');

function counts(connections) {
  const rows = connections.flatMap(rowsOf);
  return { total: rows.length, on: rows.filter((r) => r.on).length };
}
/** What Tim says at the top of the calendars page. */
export function headline(connections) {
  const failing = connections.filter((c) => c.failing),
    { total, on } = counts(connections);
  if (failing.length > 1) return 'I can’t read some of your calendars.';
  if (failing.length) return 'I can’t read ' + spoken(failing[0]) + '.';
  if (total === 1) return 'I check your Google calendar.';
  return on === total
    ? 'I check all ' + total + ' of your calendars.'
    : 'I check ' + on + ' of your ' + total + ' calendars.';
}

/** The calendars' part of the account page: how many count, and the way to change them. */
export function calendarsSection(connections, at) {
  const { total, on } = counts(connections);
  const failing = connections.some((c) => c.failing);
  const kinds = [...new Set(connections.map((c) => (c.kind === 'feed' ? 'links' : KINDS[c.kind])))];
  const brief =
    total === 1
      ? 'Your main Google calendar.'
      : (on === total ? 'All ' + total : on + ' of ' + total) +
        ', in ' +
        listed.format(kinds) +
        '.';
  return markup`<h2 id="calendars">Calendars I check</h2>${
    failing
      ? markup`<p><strong>${headline(connections)}</strong> Guests see no times until I can.</p>`
      : markup`<p>${brief}</p>`
  }<form method="get" action="${at('/calendars')}"><button${failing ? '' : markup` class="quiet"`}>${failing ? 'Fix my calendars' : 'Manage my calendars'}</button></form>`;
}

/** The way to make a connection readable again, by kind. */
function repair(c, at) {
  if (c.kind === 'feed') return markup`<p>Check that the link still opens, or remove it.</p>`;
  const label = 'Reconnect ' + KINDS[c.kind];
  if (c.id === 'main')
    return markup`<form method="get" action="${at('/signin')}"><button>${label}</button></form>`;
  if (c.kind === 'apple')
    return markup`<form method="get" action="${at('/calendars/add/apple')}">${hidden('again', c.id)}<button>${label}</button></form>`;
  const action = at('/calendars/' + (c.kind === 'google' ? 'google' : 'microsoft'));
  return markup`<form method="post" action="${action}"><button>${label}</button></form>`;
}

/** The switches of an Apple or Microsoft account. They save themselves; without script, a button does. */
function switches(c, rows, at) {
  const all = rows.every((r) => r.on);
  return markup`<form method="post" action="${at('/calendars/choose')}" data-switches>${hidden('id', c.id)}${
    rows.length > 1 &&
    markup`<div class="line"><span class="fine" aria-live="polite" data-note>What makes you busy?</span><button type="button" class="link" data-all hidden>Switch all ${all ? 'off' : 'on'}</button></div>`
  }${rows.map(
    (r) =>
      markup`<label class="line"><span>${r.name}${r.subscribed && markup`<span class="fine">Subscribed</span>`}</span><input type="checkbox" role="switch" name="on" value="${r.path}"${r.on && markup` checked`}></label>`,
  )}<noscript><button class="quiet">Save these</button></noscript></form>`;
}

function googleRows(c, rows, at) {
  return rows.map(
    (r) =>
      markup`<div class="line"><span><strong>${r.name}</strong>${
        r.main &&
        markup`<span class="fine">${c.id === 'main' ? 'Bookings go here, so I always check it' : 'I always check it'}</span>`
      }</span>${
        !r.main &&
        markup`<form method="post" action="${at('/calendars/remove')}">${hidden('id', c.id)}${hidden('calendar', r.name)}<button class="link" aria-label="Remove ${r.name}">Remove</button></form>`
      }</div>`,
  );
}

function account(c, zone, open, at) {
  const rows = rowsOf(c),
    kind = KINDS[c.kind],
    feed = c.kind === 'feed';
  const since =
    c.failing &&
    new Date(c.failing).toLocaleString('en-US', {
      timeZone: zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const verb = feed ? 'Remove' : 'Disconnect',
    what = feed ? c.name : kind;
  return markup`<section class="account">${
    since &&
    markup`<div class="failing"><p><strong>I can’t read ${what} since ${since}.</strong> Guests see no times until I can.</p>${repair(c, at)}</div>`
  }<details${open && markup` open`}><summary><span><strong>${feed ? c.name : kind}</strong> <span class="fine">${feed ? kind : c.name}</span><span class="what" data-summary>${summaryOf(c)}</span></span>${DOWN}</summary><div class="inside">${
    feed
      ? markup`<p class="fine">An all-day event in it closes the whole day, unless it’s marked free.</p>`
      : c.kind === 'google'
        ? markup`${googleRows(c, rows, at)}<p><a href="${at('/calendars/add/google')}">Add another from this account</a></p>`
        : switches(c, rows, at)
  }${
    c.id !== 'main' &&
    markup`<details class="leave"><summary>${verb} ${what}</summary><p><strong>Stop checking ${what}?</strong> Guests could then book over anything in it.</p><form method="post" action="${at('/calendars/remove')}">${hidden('id', c.id)}<div class="row"><button type="button" class="quiet" data-keep hidden>Keep it</button><button class="quiet">${verb}</button></div></form></details>`
  }</div></details></section>`;
}

/**
 * "Calendars I check": one line per connected account, which opens to its calendars. An account
 * that can't be read comes first, with the way to fix it. `open` is the id of one to show open.
 */
export function calendarsPage(console, connections, zone, open) {
  const failing = connections.some((c) => c.failing),
    single = counts(connections).total === 1;
  const order = [...connections].sort((a, b) => !!b.failing - !!a.failing);
  return console.page(
    'Calendars I check',
    markup`<p>I offer a time only when you’re free${single ? '' : ' in every one I check'}. ${PRIVATE}</p>${order.map((c) => account(c, zone, c.id === open, console.at))}${
      single &&
      markup`<p>Keep another calendar for work or family? Add it, and I’ll offer only times that are free in both.</p>`
    }<form method="get" action="${console.at('/calendars/add')}"><button>Add a calendar</button></form><script src="${console.at('/console.js')}" defer></script>`,
    200,
    {
      mood: failing ? 'gone' : 'booked',
      say: headline(connections),
      back: { href: console.at('/'), label: 'Your link' },
    },
  );
}

const choice = (at, kind, name, line) =>
  markup`<a class="pick" href="${at('/calendars/add/' + kind)}"><span><strong>${name}</strong><span class="fine">${line}</span></span>${NEXT}</a>`;

/** Where the next calendar is: one row per kind, each leading to its own step. */
export function addPage(console, { microsoft }) {
  return console.page(
    'Add a calendar',
    markup`${choice(console.at, 'google', 'Google', 'Another account, or one more calendar in yours')}${
      microsoft && choice(console.at, 'microsoft', 'Microsoft', 'Outlook and Microsoft 365')
    }${choice(console.at, 'apple', 'Apple', 'Every calendar in your iCloud account')}${choice(console.at, 'feed', 'A calendar link', 'Any webcal link, such as a team’s fixtures')}<p class="fine">${PRIVATE}</p>`,
    200,
    {
      mood: 'asking',
      say: 'Where’s the next calendar?',
      back: { href: console.at('/calendars'), label: 'Calendars I check' },
    },
  );
}

const STEPS = {
  google: {
    say: 'Let’s add a Google calendar.',
    body: ({ connections, at }) =>
      markup`<h2>Another account</h2><p>Sign in with the other account. I’ll check its main calendar.</p><form method="post" action="${at('/calendars/google')}"><button>Continue with Google</button></form><hr><h2>One more calendar in an account</h2><p>In Google Calendar on the web, open the calendar’s settings and copy its Calendar ID from “Integrate calendar”.</p><form method="post" action="${at('/calendars/calendar')}"><label>Account <select name="account">${connections
        .filter((c) => c.kind === 'google')
        .map(
          (c) => markup`<option>${c.name}</option>`,
        )}</select></label><label>Calendar ID <input name="calendar" required maxlength="300" autocomplete="off" placeholder="…@group.calendar.google.com"></label><button class="quiet">Check this calendar</button></form>`,
  },
  microsoft: {
    say: 'Let’s add your Microsoft calendars.',
    body: ({ at }) =>
      markup`<p>For Outlook and Microsoft 365. I’ll see when you’re busy, not what your meetings are about.</p><form method="post" action="${at('/calendars/microsoft')}"><button>Continue with Microsoft</button></form><p class="fine">A work account may need its administrator to approve me first.</p>`,
  },
  apple: {
    say: 'Let’s add your Apple calendars.',
    body: ({ again, at }) =>
      markup`<p>Apple needs a password made just for me. At <a href="https://account.apple.com/account/manage" target="_blank" rel="noopener">account.apple.com</a>, open App-Specific Passwords and make one called “Ask for a time”.</p><form method="post" action="${at('/calendars/apple')}"><label>Apple Account email <input name="account" type="email" value="${again?.kind === 'apple' ? again.name : ''}" required maxlength="200" autocomplete="off"></label><label>App-specific password <input name="password" type="password" required maxlength="40" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx"></label><button>Connect Apple calendars</button></form><p class="fine">That password could also open your iCloud Mail and Contacts. I only ever read your calendars, and I keep it encrypted. You can cancel it at Apple any time. Changing your Apple password cancels it too.</p>`,
  },
  feed: {
    say: 'Let’s add a calendar link.',
    body: ({ at }) =>
      markup`<p>For a calendar you subscribe to, such as a team’s fixtures. Subscriptions kept in iCloud come with your Apple calendars.</p><form method="post" action="${at('/calendars/feed')}"><label>Link <input name="link" required maxlength="2000" autocomplete="off" placeholder="webcal://"></label><label>What to call it <input name="name" maxlength="60" autocomplete="off"></label><button>Check this calendar</button></form><p class="fine">An all-day event in it closes the whole day, unless it’s marked free.</p>`,
  },
};
/** One kind's step, or nothing for a kind that isn't offered. `again` is a connection to renew. */
export function addStep(console, kind, { connections, microsoft, again }) {
  if (!Object.hasOwn(STEPS, kind) || (kind === 'microsoft' && !microsoft)) return null;
  const { say, body } = STEPS[kind];
  return console.page('Add a calendar', body({ connections, again, at: console.at }), 200, {
    mood: 'asking',
    say,
    back: { href: console.at('/calendars/add'), label: 'Add a calendar' },
  });
}

/**
 * Saves a switch as soon as it is flipped. Saves go one at a time, so the last flip wins, and
 * a switch that couldn't be saved goes back to how the server has it.
 */
export const SWITCHES_SCRIPT = `
for (const form of document.querySelectorAll('[data-switches]')) {
  const boxes = [...form.querySelectorAll('[name=on]')],
    note = form.querySelector('[data-note]'),
    all = form.querySelector('[data-all]'),
    line = form.closest('.account').querySelector('[data-summary]');
  const checked = () => boxes.map((b) => b.checked);
  const say = (text) => { if (note) note.textContent = text; };
  const label = () => { if (all) all.textContent = 'Switch all ' + (boxes.every((b) => b.checked) ? 'off' : 'on'); };
  let saved = checked(), turn = 0, queue = Promise.resolve();
  const save = () => {
    const mine = ++turn;
    label();
    queue = queue.then(async () => {
      if (mine !== turn) return;
      const sent = checked(), body = new URLSearchParams(new FormData(form));
      body.set('live', '1');
      say('Saving…');
      try {
        const response = await fetch(form.action, { method: 'POST', body, redirect: 'error' });
        if (!response.ok) throw Error('Not saved');
        const now = await response.json();
        saved = sent;
        line.textContent = now.summary;
        document.querySelector('h1').textContent = now.headline;
        if (mine === turn) say('Saved');
      } catch {
        if (mine !== turn) return;
        boxes.forEach((b, i) => { b.checked = saved[i]; });
        label();
        say('That didn’t save. Please try again.');
      }
    });
  };
  form.addEventListener('change', save);
  if (all) {
    all.hidden = false;
    all.addEventListener('click', () => {
      const on = !boxes.every((b) => b.checked);
      for (const b of boxes) b.checked = on;
      save();
    });
  }
}
for (const keep of document.querySelectorAll('[data-keep]')) {
  keep.hidden = false;
  keep.addEventListener('click', () => { keep.closest('details').open = false; });
}
`;
