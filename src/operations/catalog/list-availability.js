import { Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal, refuseUnless } from '../../core/refusal.js';
import { DAY, MIN, dayKey } from '../../core/schedule.js';

const iso = (t) => new Date(t).toISOString();
const date = (day) => iso(day * DAY).slice(0, 10);

/** How many weeks past an empty first one to look when no week was asked for. */
const LOOK_AHEAD = 3;

/** `availability.list`: one week of open times and the offer that a booking must present. */
export class ListAvailability extends Operation {
  get name() {
    return 'availability.list';
  }
  get title() {
    return 'List open times';
  }
  get description() {
    return 'Lists one week of open times for an event type, starting at the first week that has any, or the still-open times of an invite, and returns an offer, valid for 15 minutes, that bookings.create or bookings.reschedule must present with one of the listed times.';
  }
  input() {
    return [
      Field.text('event_type')
        .max(40)
        .describe('An event type name from event-types.list. Not needed with booking.'),
      Field.integer('week')
        .min(0)
        .max(60)
        .says('Invalid week')
        .describe(
          'Leave out to start at the first week with open times. Weeks are seven days counted from today, not calendar weeks: 0 is today and the next six days, 1 the seven after, up to last_week. The answer gives the dates as from and to.',
        ),
      Field.text('time_zone')
        .max(80)
        .says('Invalid time zone')
        .describe('IANA zone of the guest, such as Europe/Madrid. Defaults to the owner zone.'),
      Field.booking().describe(
        'A booking token, to list the times an existing booking can move to.',
      ),
      Field.text('invite')
        .max(2000)
        .describe('An invite from an owner, to list only its times that are still open.'),
    ];
  }
  async handle({ event_type, week, time_zone, booking, invite }) {
    if (invite !== undefined) {
      refuseUnless(booking === undefined, 400, 'List an invite or a booking, not both.');
      const read = await this.engine.readInvite(invite);
      refuseUnless(read?.type, 404, 'This invite is not valid.');
      refuseUnless(read.expires > this.engine.now(), 410, 'This invite has expired.');
      const listed = await this.engine.slots(read.type, { zone: time_zone, only: read.starts });
      return { ...listed, lastWeek: 0, guest: read.guest, invite: true };
    }
    const type = booking
      ? this.engine.types.forRow(booking)
      : this.engine.types.bySlug(event_type ?? '');
    if (!type) throw new Refusal(404, 'Unknown event type.');
    const list = (week) => this.engine.slots(type, { week, zone: time_zone, row: booking });
    if (week !== undefined) return list(week);
    // Each try reads the owner's calendars, so it looks only a little ahead.
    let listed = await list(0);
    for (
      let next = 1;
      !listed.slots.length && next <= Math.min(LOOK_AHEAD, listed.lastWeek);
      next++
    )
      listed = await list(next);
    return listed;
  }
  async present({ type, slots, zone, week, lastWeek, expires, offer, guest, invite }) {
    // An invite's times can fall anywhere, so it has no week to name.
    const first = !invite && dayKey(this.engine.now(), this.engine.zone) + week * 7;
    return {
      ...(guest && { guest_email: guest }),
      event_type: type.slug,
      minutes: type.minutes,
      time_zone: zone,
      week,
      last_week: lastWeek,
      ...(!invite && { from: date(first), to: date(first + 6) }),
      slots: slots.map((t) => ({ start: iso(t), end: iso(t + type.minutes * MIN) })),
      offer,
      offer_expires: iso(expires),
    };
  }
}
