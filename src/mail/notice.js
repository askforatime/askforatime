import { SCENES } from './scenes.js';
import { formatter } from './letter.js';

const CLOCK = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** How an owner gets each kind of calendar back. `main` is the one bookings go to. */
const FIXES = {
  main: 'Sign in with Google again, and leave the calendar box ticked.',
  google: 'Connect this Google account again.',
  outlook:
    'Connect this Microsoft account again. A work account may need its administrator’s approval.',
  apple:
    'Changing your Apple password cancels the one you made for me. Make a new app-specific password and connect the account again.',
  feed: 'Check that the link still opens, or remove it.',
};

/**
 * The one email to an owner whose calendars can't be read, in the shape render.js draws. It is
 * about their link rather than a booking, so it has a list of calendars where a letter has a time.
 *
 * @param calendars `[{ kind, name, since }]`, with kind `main` for the one bookings go to.
 * @param page the account page's address, where each calendar can be connected again.
 */
export function unreadableNotice({ calendars, page, zone, owner }) {
  const f = formatter(zone),
    one = calendars.length === 1,
    lead =
      'I can’t read ' +
      (one ? 'one of your calendars' : calendars.length + ' of your calendars') +
      '. I won’t risk double-booking you, so your link shows no times until I can.';
  return {
    kind: 'unreadable',
    status: 'Needs you',
    subject:
      'Your link is showing no times: I can’t read ' + (one ? 'a calendar' : 'some calendars'),
    preview: lead,
    heading: SCENES.unreadable.say,
    title: 'Your link is showing no times',
    owner,
    lead,
    items: calendars.map(({ kind, name, since }) => ({
      name,
      detail: 'Not readable since ' + f.text(since, { ...CLOCK, timeZoneName: 'short' }),
      fix: FIXES[kind],
    })),
    note:
      'If it comes back by itself, I’ll open your times again and there’s nothing to do. ' +
      (one ? 'I won’t email you again about this one.' : 'I won’t email you again about these.'),
    action: { label: 'Fix my calendars', href: page },
    manage: null,
  };
}
