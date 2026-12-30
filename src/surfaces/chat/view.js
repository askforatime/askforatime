import { MIN } from '../../core/schedule.js';
import { Bridge } from './bridge.js';
import {
  PASSING,
  bookingCard,
  olderCard,
  pickerCard,
  waitingCard,
  whenOf,
  wordsCard,
} from './cards.js';
import { Newest } from './newest.js';

/**
 * The page a chat app shows for the tools that list times or touch a booking. It reads the same
 * result the assistant reads and can do nothing the assistant can't. Picking a time asks the
 * assistant to ask for it: the assistant knows its person's address and asks before it mails
 * anyone, so this page never collects an address or books by itself.
 */
const root = document.getElementById('view'),
  dayStyle = document.getElementById('days'),
  plain = document.documentElement.dataset.brand === 'plain';
const still = matchMedia('(prefers-reduced-motion:reduce)');
/** An offer this close to its end is renewed before the assistant is told about it. */
const NEARLY_OVER = 2 * MIN;

let input = {},
  shown = null,
  polls = 0;

const bridge = new Bridge({
  name: 'askforatime',
  // Not the release's version, which would change the page with every release.
  version: '1',
  on: {
    input: (args) => (input = args),
    result: (result) => show(result),
    cancelled: () => draw(wordsCard({ text: 'The assistant stopped before it finished.', plain })),
    context: dress,
  },
});

/** The chat app's own colours, type and theme, as it sends them. */
function dress({ theme, styles, safeAreaInsets: safe }) {
  const { style } = document.documentElement;
  if (theme) style.colorScheme = theme;
  for (const [name, value] of Object.entries(styles?.variables ?? {}))
    if (value && name.startsWith('--')) style.setProperty(name, value);
  if (styles?.css?.fonts) document.getElementById('fonts').textContent = styles.css.fonts;
  if (safe)
    style.setProperty(
      '--safe',
      [safe.top, safe.right, safe.bottom, safe.left].map((side) => (side || 0) + 'px').join(' '),
    );
}

/** The zone the assistant listed in when it was told one, or else this device's. */
const zoneOf = () =>
  input.time_zone ||
  bridge.context.timeZone ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  shown.time_zone;

function draw(card, css = '') {
  dayStyle.textContent = css;
  root.innerHTML = String(card);
  root.removeAttribute('aria-busy');
}

function answerOf({ structuredContent, content = [], isError }) {
  const text = content.find((block) => block.type === 'text')?.text ?? '';
  if (isError) throw Error(text);
  return structuredContent ?? JSON.parse(text);
}
const call = async (name, args) => answerOf(await bridge.tool(name, args));

const newest = new Newest(() => draw(olderCard()));
/** What this list is for, however the assistant wrote the link: navi, navi.askforatime.com. */
const about = () =>
  JSON.stringify([
    (input.calendar ?? '')
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split(/[./]/)[0],
    input.event_type,
    input.booking,
    input.invite,
  ]);

function show(result) {
  try {
    shown = answerOf(result);
  } catch (error) {
    draw(
      wordsCard({
        text: result.isError && error.message ? error.message : 'Ask your assistant to try again.',
        plain,
      }),
    );
    return;
  }
  render();
  if (shown.slots) newest.join(about(), Date.parse(shown.offer_expires));
}

function render() {
  if (shown.slots) {
    const { card, css } = pickerCard({
      list: shown,
      zone: zoneOf(),
      invited: input.invite !== undefined,
      moving: input.booking !== undefined,
      canTurn: bridge.canCallTools,
      plain,
    });
    draw(card, css);
    say();
    return;
  }
  draw(bookingCard({ booking: shown, zone: zoneOf(), canCheck: bridge.canCallTools, plain }));
  if (PASSING.has(shown.status) && bridge.canCallTools && polls++ < 5) setTimeout(check, 3000);
}

const after = (text) => {
  const line = document.getElementById('after');
  if (line) line.textContent = text;
};

/** Reads the booking again, after the guest confirmed or while a change goes through. */
async function check() {
  const before = shown.status;
  try {
    shown = await call('bookings_get', {
      ...(input.calendar && { calendar: input.calendar }),
      booking: shown.booking,
    });
    render();
    if (shown.status === before && !PASSING.has(before)) after('Not confirmed yet.');
  } catch {
    after('I couldn’t check just now. Try again in a moment.');
  }
}

const listWeek = (week) => call('availability_list', { ...input, week });

async function turn(week) {
  const forward = week > shown.week;
  root.setAttribute('aria-busy', 'true');
  try {
    shown = await listWeek(week);
    render();
    const arrows = [...root.querySelectorAll('a.arrow')];
    (forward ? arrows.at(-1) : arrows[0])?.focus({ preventScroll: true });
  } catch (error) {
    root.removeAttribute('aria-busy');
    root.querySelector('.weekbar').insertAdjacentHTML('afterend', '<p role="alert"></p>');
    root.querySelector('[role=alert]').textContent = error.message;
  }
}

const picked = () =>
  [...root.querySelectorAll('[name=start]:checked')].find((radio) => radio.offsetParent);

/** Says the picked time on the button, which is the whole choice in words. */
function say() {
  const radio = picked(),
    button = root.querySelector('.details button');
  if (!radio || !button) return;
  root.querySelector('.when').textContent = radio.dataset.when;
  button.textContent = button.dataset.verb + ' ' + radio.dataset.short;
  button.disabled = false;
}

/** Hands the picked time to the assistant, in the person's words, with what the tool needs. */
async function ask(button) {
  const start = Number(picked()?.value);
  if (!start) return;
  button.disabled = true;
  if (Date.parse(shown.offer_expires) - Date.now() < NEARLY_OVER && bridge.canCallTools)
    try {
      shown = await listWeek(shown.week);
      if (!shown.slots.some((slot) => Date.parse(slot.start) === start)) {
        render();
        root
          .querySelector('.picker')
          .insertAdjacentHTML('afterbegin', '<p role="alert">Someone just took that time.</p>');
        return;
      }
    } catch (error) {
      after(error.message);
      button.disabled = false;
      return;
    }
  const { calendar, booking } = input,
    { event_type, minutes, offer, guest_email } = shown,
    when = whenOf(start, start + minutes * MIN, zoneOf());
  const sentence =
    (booking ? 'Please move my meeting to ' : 'Please ask for ') +
    when +
    (calendar && !booking ? ' (' + calendar + ')' : '') +
    '.';
  await Promise.race([
    bridge.tell(
      'The person picked a time in the picker. Pass these to ' +
        (booking ? 'bookings_reschedule' : 'bookings_create') +
        ': ' +
        JSON.stringify({
          calendar,
          booking,
          ...(!booking && { event_type, guest_email }),
          start: new Date(start).toISOString(),
          offer,
        }),
    ),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  try {
    await bridge.say(sentence);
    after('Sent to your assistant.');
  } catch {
    after('Tell your assistant: “' + sentence + '”');
    button.disabled = false;
  }
}

root.addEventListener('submit', (event) => {
  event.preventDefault();
  ask(root.querySelector('.details button'));
});
root.addEventListener('change', say);
root.addEventListener('click', (event) => {
  const target = event.target.closest('a,[data-do]');
  if (target?.dataset.do === 'check') check();
  if (target?.dataset.do === 'open')
    bridge.open(shown.manage_url).catch(() => after('Manage it here: ' + shown.manage_url));
  const week = target?.getAttribute('href')?.match(/^#week-(\d+)$/)?.[1];
  if (week !== undefined) {
    event.preventDefault();
    if (!root.hasAttribute('aria-busy')) turn(Number(week));
  }
  // A tap, not an arrow key, brings the button into view.
  if (event.target.name === 'start' && event.detail)
    requestAnimationFrame(() =>
      root
        .querySelector('.details')
        ?.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' }),
    );
});
// Someone back from their email wants to see it confirmed.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && shown?.status === 'awaiting_confirmation' && bridge.canCallTools) check();
});

new ResizeObserver(() =>
  bridge.notify('ui/notifications/size-changed', {
    width: Math.ceil(innerWidth),
    height: Math.ceil(root.getBoundingClientRect().height),
  }),
).observe(root);

draw(waitingCard());
bridge.connect();
