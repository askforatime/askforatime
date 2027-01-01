import { Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal, refuseUnless } from '../../core/refusal.js';
import { DAY, MIN, dayKey } from '../../core/schedule.js';
import { Shape } from '../shape.js';

const iso = (t) => new Date(t).toISOString();
const date = (day) => iso(day * DAY).slice(0, 10);

/** `availability.list`: one week of open times and the offer that a booking must present. */
export class ListAvailability extends Operation {
  get name() {
    return 'availability.list';
  }
  get title() {
    return 'List open times';
  }
  get description() {
    return 'Lists one week of open times for an event type, starting at the first week that has any. Use it when someone wants to know when they can meet, and always before bookings.create or bookings.reschedule: they need its offer, which lasts 15 minutes, and one of its times. With an invite it lists the times that are still open.';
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
  output() {
    const { object, text, number, time, date, list } = Shape;
    return object(
      {
        event_type: text(),
        minutes: number(),
        time_zone: text('The zone to show the guest.'),
        week: number('The week listed.'),
        last_week: number('The last week that can be asked for.'),
        slots: list(object({ start: time(), end: time() }), 'The open times. Empty when none are.'),
        offer: text('Send it back with the chosen start. Not for the person to read.'),
        offer_expires: time(),
      },
      {
        from: date('The first day listed, in the owner’s zone. Missing for an invite.'),
        to: date('The last day listed.'),
        price: text('What the guest pays, such as $150. Missing when the meeting is free.'),
        guest_email: text('Who the invite is for, when it names someone.'),
      },
    );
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
    const listed = await this.engine.slots(type, { week, zone: time_zone, row: booking });
    return { ...listed, moving: !!booking };
  }
  async present({ type, slots, zone, week, lastWeek, expires, offer, guest, invite, moving }) {
    // An invite's times can fall anywhere, so it has no week to name.
    const first = !invite && dayKey(this.engine.now(), this.engine.zone) + week * 7;
    return {
      ...(guest && { guest_email: guest }),
      event_type: type.slug,
      minutes: type.minutes,
      // Moving a booking costs nothing more.
      ...(type.price && !moving && { price: type.price.text }),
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
