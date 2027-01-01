import { Payment, termsNow } from '../core/payments.js';
import { Price } from '../core/price.js';
import { SCENES } from './scenes.js';

/**
 * The words of each email about a booking, as data: `letter()` returns them for one booking and
 * both the HTML and the plain-text versions are drawn from the same answer, so they cannot say
 * different things. `tim` is Tim speaking; `plain` is for a deployment with THEME=plain.
 *
 * A letter never quotes the note a guest or an agent wrote. Anyone can ask for a time in someone
 * else's name, so a note here would let a stranger send their own words from the owner's address.
 */
const WORDS = {
  confirm: {
    status: 'Please confirm',
    action: 'Review and confirm',
    tim: {
      lead: (f) =>
        f.asker + ' asked for this time for you. Nothing is on the calendar until you say yes.',
      note: (f) =>
        (f.until ? 'I’m holding it until ' + f.until + '. ' : '') +
        'Didn’t ask for this? Ignore this email and I’ll let the time go.',
    },
    plain: {
      heading: 'Please confirm your meeting',
      lead: (f) =>
        f.asker + ' asked to book this time for you. Nothing is scheduled until you confirm.',
      note: (f) =>
        (f.until ? 'The time is held until ' + f.until + '. ' : '') +
        'If you did not ask for this, ignore this message and the hold will lapse.',
    },
  },
  confirmed: {
    status: 'Booked',
    tim: {
      lead: () => 'It’s on the calendar, and the invitation is attached.',
      note: () => 'Something came up? No hard feelings. I can move it or call it off.',
    },
    plain: {
      heading: 'Your meeting is scheduled',
      lead: () => 'The calendar invitation is attached.',
      note: () => 'Need to make a change?',
    },
  },
  rescheduled: {
    status: 'New time',
    tim: {
      lead: () => 'I’ve moved it on the calendar, and the updated invitation is attached.',
      note: () => 'Still not right? I can move it again or call it off.',
    },
    plain: {
      heading: 'Your meeting has moved',
      lead: () => 'The updated calendar invitation is attached.',
      note: () => 'Need to make another change?',
    },
  },
  cancelled: {
    status: 'Canceled',
    action: 'Find another time',
    tim: {
      lead: () => 'This meeting is canceled. There’s nothing else you need to do.',
      note: () => 'Want to try again? I’m happy to look for another time.',
    },
    plain: {
      heading: 'Your meeting is canceled',
      lead: () => 'It has been removed from the calendar.',
      note: () => '',
    },
  },
  /** Paid for, but the time couldn't be booked. */
  refunded: {
    status: 'Refunded',
    action: 'Find another time',
    tim: {
      lead: (f) =>
        'I couldn’t book this time after all, so your ' + f.price + ' is on its way back.',
      note: () => 'Banks usually take 5 to 10 days to show it. I’m happy to look for another time.',
    },
    plain: {
      heading: 'Your payment is refunded',
      lead: (f) =>
        'This time could no longer be booked, so your ' + f.price + ' is on its way back.',
      note: () => 'Banks usually take 5 to 10 days to show it.',
    },
  },
  reminder: {
    status: 'Reminder',
    tim: {
      lead: () => 'Just a friendly nudge, so it doesn’t sneak up on you.',
      note: () => 'Something came up? No hard feelings. I can move it or call it off.',
    },
    plain: {
      heading: 'Your meeting is coming up',
      lead: () => 'This is a reminder of your upcoming meeting.',
      note: () => 'Need to make a change?',
    },
  },
};

/** What a letter about a paid meeting adds or says instead, on top of the words above. */
function aboutMoney(kind, row, facts, now) {
  const { price } = facts;
  if (kind === 'confirm' && [Payment.Due, Payment.Open].includes(row.payment))
    return {
      status: 'Pay to confirm',
      action: 'Review and pay',
      lead:
        facts.asker +
        ' asked for this time for you. It costs ' +
        price +
        ', and nothing is on the calendar until you pay. ' +
        termsNow(row, now),
    };
  if (kind === 'confirmed' && row.payment === Payment.Paid)
    return { more: ' Your ' + price + ' is paid. ' + termsNow(row, now) };
  if (kind === 'cancelled' && [Payment.Refunding, Payment.Refunded].includes(row.payment))
    return {
      more: ' Your ' + price + ' is on its way back. Banks usually take 5 to 10 days to show it.',
    };
  if (kind === 'cancelled' && row.payment === Payment.Paid)
    return { more: ' It was too late for a refund, so your ' + price + ' was not returned.' };
  return {};
}

/** Intl puts narrow and thin spaces in times, which some mail clients draw as boxes. */
const spaced = (text) => text.replace(/[\u2009\u202f]/g, ' ');

const CLOCK = { hour: 'numeric', minute: '2-digit' };

export function formatter(zone) {
  const make = (options) => new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options });
  return {
    text: (t, options) => spaced(make(options).format(t)),
    part: (t, type, options) =>
      make(options)
        .formatToParts(t)
        .find((p) => p.type === type).value,
  };
}

/** When the booking is, in the guest's own time zone, in the pieces a letter shows. */
function moment(row, f) {
  const end = row.start + row.minutes * 60000;
  return {
    month: f.text(row.start, { month: 'short' }),
    day: f.text(row.start, { day: 'numeric' }),
    weekday: f.text(row.start, { weekday: 'short' }),
    date: f.text(row.start, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
    // Each end is formatted alone: a range over midnight would repeat the whole date.
    time: f.text(row.start, CLOCK) + ' – ' + f.text(end, CLOCK),
    zone: f.part(row.start, 'timeZoneName', { timeZoneName: 'longGeneric' }),
    short:
      f.text(row.start, { weekday: 'short', month: 'short', day: 'numeric' }) +
      ' at ' +
      f.text(row.start, { ...CLOCK, timeZoneName: 'short' }),
  };
}

/** Everything one email says, before it is drawn. `url` is the guest's manage link. */
export function letter(row, kind, url, brand, now = Date.now()) {
  const words = WORDS[kind],
    voice = brand.branded ? words.tim : words.plain,
    f = formatter(row.guest_zone || brand.zone),
    when = moment(row, f);
  const facts = {
    asker: row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant',
    until:
      row.expires && f.text(row.expires, { weekday: 'long' }) + ' at ' + f.text(row.expires, CLOCK),
    price: Price.of(row)?.text,
  };
  const money = aboutMoney(kind, row, facts, now),
    status = money.status ?? words.status,
    lead = (money.lead ?? voice.lead(facts)) + (money.more ?? '');
  const heading = brand.branded ? SCENES[kind].say : voice.heading;
  const book = new URL('/', url).href;
  return {
    kind,
    status,
    subject: status + ': ' + brand.title + ' on ' + when.short,
    // The line an inbox shows after the subject, which already has the time.
    preview: lead,
    heading,
    title: brand.title,
    owner: brand.owner,
    when: { ...when, minutes: row.minutes + ' minutes' },
    lead,
    note: voice.note(facts),
    action: {
      confirm: { label: money.action ?? words.action, href: url },
      refunded: { label: words.action, href: book },
      cancelled: { label: words.action, href: book },
    }[kind] ?? { label: 'Join Google Meet', href: row.meet },
    // The confirm email's button already opens the manage page, and a canceled booking has none.
    manage: ['confirm', 'cancelled', 'refunded'].includes(kind)
      ? null
      : { label: 'Reschedule or cancel', href: url },
  };
}
