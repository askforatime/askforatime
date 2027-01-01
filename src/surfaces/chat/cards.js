import { dayKey, MIN } from '../../core/schedule.js';
import { markup, raw } from '../html.js';
import { byDay, dayPanels, stripDays, weekStrip, zoneName } from '../picker.js';
import { tim } from '../tim.js';

/**
 * What the chat view shows, as markup: the web picker's own week and times, and a booking as it
 * stands. The words are here; view.js decides when each is shown.
 */

/** An offer lasts this long, so its end says when the times were listed. */
const OFFER_LASTS = 15 * MIN;

const format = (zone, options) => new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options });
/** "Tuesday, January 12, 9:00 – 9:30 AM CST" */
export const whenOf = (start, end, zone) =>
  format(zone, { weekday: 'long', month: 'long', day: 'numeric' }).format(start) +
  ', ' +
  format(zone, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).formatRange(
    start,
    end,
  );
const clockOf = (time, zone) =>
  format(zone, { hour: 'numeric', minute: '2-digit' }).format(time) +
  (dayKey(time, zone) === dayKey(Date.now(), zone)
    ? ''
    : ' on ' + format(zone, { month: 'long', day: 'numeric' }).format(time));

/** Every card opens the same way. `line` is Tim's; without Tim the card has only its title. */
const top = ({ mood, line, title, under, plain }) =>
  markup`<div class="top">${!plain && raw(tim(mood, 60))}<div>${!plain && markup`<p class="line">${line}</p>`}<h1>${title}</h1>${under && markup`<p class="soft">${under}</p>`}</div></div>`;

const page = (week) => '#week-' + week;

/** The open times of `list`, an availability.list result. */
export function pickerCard({ list, zone, invited, moving, canTurn, plain }) {
  const { minutes, week } = list,
    lastWeek = canTurn ? list.last_week : week,
    starts = list.slots.map((slot) => Date.parse(slot.start)),
    open = byDay(starts, zone);
  const from = dayKey(Date.parse(list.offer_expires) - OFFER_LASTS, zone) + week * 7;
  const strip =
    !invited &&
    weekStrip({
      days: stripDays(from, [...open.keys()]),
      open,
      pageOf: page,
      week: canTurn ? week : 0,
      lastWeek: canTurn ? lastWeek : 0,
    });
  const head = top({
    mood: starts.length ? 'found' : 'gone',
    line: starts.length
      ? moving
        ? 'Let’s find you a new time.'
        : 'I found some times.'
      : 'Nothing open here.',
    title: moving ? 'Pick a new time' : 'Pick a time',
    under: [minutes + ' minutes', list.price, zoneName(zone)].filter(Boolean).join(' · '),
    plain,
  });
  if (!starts.length)
    return {
      css: '',
      card: markup`${head}<form class="picker">${strip}<p>${invited ? 'None of the chosen times are open any more.' : 'There are no open times on these days.'}</p>${!invited && week < lastWeek && markup`<a class="button" href="${page(week + 1)}">Look at the next week</a>`}</form>`,
    };
  const { css, panels } = dayPanels({ strip, open, minutes, zone });
  return {
    css,
    card: markup`${head}<form class="picker">${strip}${panels}<div class="details"><p class="when" aria-live="polite"></p><button data-verb="${moving ? 'Move to' : 'Ask for'}"></button><p class="soft" id="after" role="status">${moving ? 'Your assistant makes the move.' : list.price ? 'Nothing is booked until you pay, from the email I send.' : 'Nothing is booked until you confirm by email.'}</p></div></form>`,
  };
}

/** What each status looks like: Tim's mood and line, the title, and what happens next. */
const STATUS = {
  awaiting_confirmation: {
    mood: 'asking',
    line: 'I’m holding this time for you.',
    title: 'Check your email to confirm',
    next: ({ guest_email, confirm_by }, zone) =>
      markup`Open the email sent to <b>${guest_email}</b> and confirm by ${clockOf(Date.parse(confirm_by), zone)}. Nothing is on the calendar yet.`,
  },
  /** Awaiting confirmation too, by paying. The card never links to the payment. */
  due: {
    mood: 'asking',
    line: 'I’m holding this time for you.',
    title: 'Check your email to finish',
    next: ({ guest_email, confirm_by, payment }, zone) =>
      markup`This meeting costs ${payment.price}. Open the email sent to <b>${guest_email}</b> and pay by ${clockOf(Date.parse(confirm_by), zone)}. Nothing is on the calendar yet.`,
  },
  pending: {
    mood: 'checking',
    line: 'Hang on, I’m updating the calendar.',
    title: 'Adding it to the calendar',
  },
  confirmed: {
    mood: 'booked',
    line: 'You’re booked!',
    title: 'On the calendar',
    next: ({ guest_email }) => markup`The invitation goes to <b>${guest_email}</b>.`,
  },
  rescheduling: {
    mood: 'checking',
    line: 'Hang on, I’m updating the calendar.',
    title: 'Moving your meeting',
  },
  cancelling: {
    mood: 'checking',
    line: 'Hang on, I’m updating the calendar.',
    title: 'Taking it off the calendar',
  },
  cancelled: {
    mood: 'asking',
    line: 'All done. It’s off the calendar.',
    title: 'Meeting cancelled',
    next: ({ payment }) =>
      ['refund_pending', 'refunded'].includes(payment?.status) &&
      markup`Your ${payment.price} is on its way back.`,
    over: true,
  },
  conflict: {
    mood: 'gone',
    line: 'Oh no, someone just took that time.',
    title: 'This time is taken',
    next: () => 'Ask your assistant for another time.',
    over: true,
  },
  expired: {
    mood: 'gone',
    line: 'That request ran out of time.',
    title: 'Not confirmed in time',
    next: () => 'The time was released. Ask your assistant for a new one.',
    over: true,
  },
};
/** Statuses that pass by themselves in a few seconds. */
export const PASSING = new Set(['pending', 'rescheduling', 'cancelling']);

/** `booking` as BookingPresenter wrote it. The card never says it is booked before it is. */
export function bookingCard({ booking, zone, canCheck, plain }) {
  const due = booking.payment?.status === 'due',
    status = STATUS[due ? 'due' : booking.status] ?? STATUS.pending,
    start = Date.parse(booking.requested_start ?? booking.start),
    waiting = booking.status === 'awaiting_confirmation';
  return markup`${top({ ...status, plain })}<p class="when${status.over && ' over'}">${whenOf(start, start + booking.minutes * MIN, zone)}</p>${status.next && markup`<p>${status.next(booking, zone)}</p>`}${waiting && canCheck && markup`<button class="quiet" data-do="check">${due ? 'I’ve paid' : 'I’ve confirmed it'}</button>`}${booking.status === 'confirmed' && markup`<button class="quiet" data-do="open">Move or cancel</button>`}<p class="soft" id="after" role="status"></p>`;
}

/** A tool's refusal, or anything the view can't draw. */
export const wordsCard = ({ text, plain }) =>
  markup`${top({ mood: 'gone', line: 'That didn’t work.', title: 'No luck this time', plain })}<p>${text}</p>`;

/** A picker the assistant has since listed again. One line, so the chat has one picker to use. */
export const olderCard = () =>
  markup`<p class="soft older">There’s a newer list of times in this chat.</p>`;

/** The picker's outline while the assistant is still asking. */
export const waitingCard = () =>
  markup`<div class="wait" role="status" aria-label="Looking at the calendar"><i class="long"></i><div>${Array.from({ length: 7 }, () => markup`<i></i>`)}</div><div>${Array.from({ length: 4 }, () => markup`<i class="low"></i>`)}</div></div>`;
