import { Operation } from '../operation.js';
import { Branding } from '../../core/branding.js';
import { refundTerms } from '../../core/price.js';
import { Shape } from '../shape.js';

/** One kind of meeting, as `service.describe` and `event-types.list` answer with it. */
export const EVENT_TYPE = Shape.object(
  {
    name: Shape.text('What to send as event_type.'),
    title: Shape.text(),
    minutes: Shape.number(),
    booking_page: Shape.link('The same meeting on the web, for a person.'),
  },
  {
    description: Shape.text(),
    price: Shape.text('What the guest pays, such as $150. Missing when the meeting is free.'),
    refunds: Shape.text('When a guest who paid gets the money back.'),
  },
);

/** `service.describe`: what this calendar offers and how to book it, in one read. */
export class DescribeService extends Operation {
  get name() {
    return 'service.describe';
  }
  get title() {
    return 'See how to book';
  }
  get description() {
    return 'Tells whose calendar this is, which meetings they offer and how a request is confirmed. Use it first, before listing times.';
  }
  output() {
    const { object, text, number, link, list } = Shape;
    return object(
      {
        owner: text('Whose calendar this is.'),
        time_zone: text('The owner’s zone.'),
        event_types: list(EVENT_TYPE),
        bookings: object({
          from_agents: text(
            'What a request from an assistant does: `confirm` holds the time until the guest confirms by email, `direct` books at once, `off` means only the booking page takes bookings.',
          ),
          confirmation_window_minutes: number('How long the guest has to confirm.'),
        }),
      },
      { privacy_url: link(), how_to_book: list(text()) },
    );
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
        ...(types.all().some((t) => t.price)
          ? [
              'A meeting with a price is always held until the guest pays for it, on the web, through the manage link they are emailed.',
            ]
          : []),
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
      ...(type.price && { price: type.price.text, refunds: refundTerms(type.refundNotice) }),
      booking_page: origin + '/' + type.slug,
    };
  }
}
