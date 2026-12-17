import { Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal } from '../../core/refusal.js';
import { MIN } from '../../core/schedule.js';

const iso = (t) => new Date(t).toISOString();

/** `availability.list`: one week of open times and the offer that a booking must present. */
export class ListAvailability extends Operation {
  get name() {
    return 'availability.list';
  }
  get description() {
    return 'Lists one week of open times for an event type and returns an offer, valid for 15 minutes, that bookings.create or bookings.reschedule must present with one of the listed times.';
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
        .describe('0 for the current week, 1 for the next, up to last_week.'),
      Field.text('time_zone')
        .max(80)
        .says('Invalid time zone')
        .describe('IANA zone of the guest, such as Europe/Madrid. Defaults to the owner zone.'),
      Field.booking().describe(
        'A booking token, to list the times an existing booking can move to.',
      ),
    ];
  }
  async handle({ event_type, week = 0, time_zone, booking }) {
    const type = booking
      ? this.engine.types.forRow(booking)
      : this.engine.types.bySlug(event_type ?? '');
    if (!type) throw new Refusal(404, 'Unknown event type.');
    return this.engine.slots(type, { week, zone: time_zone, row: booking });
  }
  async present({ type, slots, zone, week, lastWeek, expires, offer }) {
    return {
      event_type: type.slug,
      minutes: type.minutes,
      time_zone: zone,
      week,
      last_week: lastWeek,
      slots: slots.map((t) => ({ start: iso(t), end: iso(t + type.minutes * MIN) })),
      offer,
      offer_expires: iso(expires),
    };
  }
}
