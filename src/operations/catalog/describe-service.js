import { Operation } from '../operation.js';
import { Branding } from '../../core/branding.js';

/** `service.describe`: what this calendar offers and how to book it, in one read. */
export class DescribeService extends Operation {
  get name() {
    return 'service.describe';
  }
  get title() {
    return 'See how to book';
  }
  get description() {
    return 'Describes whose calendar this is, the event types on offer and the rules for booking. Start here.';
  }
  async handle() {
    const { types, env } = this.engine,
      brand = new Branding(env);
    return {
      owner: brand.owner,
      time_zone: types.zone,
      event_types: types.all().map((t) => DescribeService.eventType(t, env.PUBLIC_ORIGIN)),
      bookings: {
        from_agents: types.rules.agents,
        confirmation_window_minutes: types.rules.hold_minutes,
      },
      how_to_book: [
        'Call availability.list with an event_type to get open times and an offer.',
        'Call bookings.create with that offer, one of its start times and the guest_email of the person the meeting is for.',
        types.rules.agents === 'confirm'
          ? 'The guest receives an email and confirms through the manage link. Until then nothing is on the calendar. A pass from the owner skips this step.'
          : 'The booking is placed on the calendar at once and the guest receives an invitation.',
        'Keep the returned booking token: bookings.get, bookings.reschedule and bookings.cancel take it.',
      ],
      ...(brand.privacyUrl && { privacy_url: brand.privacyUrl }),
    };
  }
  static eventType(type, origin) {
    return {
      name: type.slug,
      title: type.title,
      ...(type.description && { description: type.description }),
      minutes: type.minutes,
      booking_page: origin + '/' + type.slug,
    };
  }
}
