import { Payment, refundableUntil } from '../../core/payments.js';
import { Price } from '../../core/price.js';
import { MIN } from '../../core/schedule.js';
import { Shape } from '../shape.js';

const iso = (t) => new Date(t).toISOString();
const STATUS = {
  held: 'awaiting_confirmation',
  reserved: 'pending',
  creating: 'pending',
  confirmed: 'confirmed',
  moving: 'rescheduling',
  move_issued: 'rescheduling',
  cancelling: 'cancelling',
  cancelled: 'cancelled',
  discarding: 'conflict',
  conflict: 'conflict',
  expired: 'expired',
};
const NEXT = {
  awaiting_confirmation:
    'Nothing is on the calendar yet. The guest was sent this manage link by email and must open it and confirm before confirm_by, or the time is released.',
  pending: 'The calendar event is being created. Read the booking again in a few seconds.',
  confirmed: 'The meeting is on the calendar and the guest has an invitation.',
  rescheduling: 'The move is in progress. Read the booking again in a few seconds.',
  cancelling: 'The cancellation is in progress. Read the booking again in a few seconds.',
  cancelled: 'The meeting was cancelled.',
  conflict:
    'The time was taken before the booking could be confirmed. List availability and book another time.',
  expired:
    'The guest did not confirm in time and the time was released. List availability and book again.',
};

/** Where the money is, as every surface says it. A guest on Stripe's page still has to pay. */
const PAYMENT = {
  [Payment.Due]: 'due',
  [Payment.Open]: 'due',
  [Payment.Paid]: 'paid',
  [Payment.Refunding]: 'refund_pending',
  [Payment.Refunded]: 'refunded',
};
const NEXT_WHEN_DUE =
  'Nothing is on the calendar yet. The guest confirms by paying, from the manage link, before confirm_by, or the time is released.';

const { object, text, number, time, link, list } = Shape;
/** A booking as every operation answers with it. */
export const BOOKING = object(
  {
    booking: text('The booking token. Keep it: checking, moving and cancelling need it.'),
    status: text(
      'Where the booking stands. While it is `awaiting_confirmation` or `pending`, nothing is on the calendar yet.',
      {
        enum: [...new Set(Object.values(STATUS))],
      },
    ),
    event_type: text(),
    minutes: number(),
    start: time(),
    end: time(),
    time_zone: text('The zone to show the guest.'),
    guest_email: text(),
    additional_emails: list(text()),
    manage_url: link(
      'The guest’s own page for this booking. Whoever has it can change the booking.',
    ),
    revision: number('Goes up each time the booking moves.'),
    next: text('What happens next, in words.'),
  },
  {
    requested_start: time('Where the booking is being moved to.'),
    meeting_url: link('The video link, once confirmed.'),
    confirm_by: time('When the held time is released unless the guest confirms.'),
    payment: object(
      {
        status: text('`due` until the guest pays. Only they can, from the manage link.', {
          enum: [...new Set(Object.values(PAYMENT))],
        }),
        price: text('Such as $150.'),
        amount: number('In the currency’s smallest unit, such as cents.'),
        currency: text(),
      },
      {
        refundable_until: time('Cancelling after this doesn’t give the money back.'),
      },
    ),
  },
);

/** The one shape in which a booking leaves the service, on every surface. */
export class BookingPresenter {
  constructor(engine) {
    this.engine = engine;
  }
  async present(row) {
    const type = this.engine.types.forRow(row),
      status = STATUS[row.state] ?? 'pending',
      payment = BookingPresenter.payment(row);
    return {
      booking: await this.engine.token(row.id),
      status,
      event_type: type.slug,
      minutes: row.minutes,
      start: iso(row.start),
      end: iso(row.start + row.minutes * MIN),
      ...(row.target != null && { requested_start: iso(row.target) }),
      time_zone: row.guest_zone || this.engine.zone,
      guest_email: row.guest,
      additional_emails: JSON.parse(row.additional ?? '[]'),
      ...(status === 'confirmed' && row.meet && { meeting_url: row.meet }),
      ...(row.state === 'held' && { confirm_by: iso(row.expires) }),
      ...(payment && { payment }),
      manage_url: await this.engine.manageUrl(row.id),
      revision: row.revision,
      next: payment?.status === 'due' ? NEXT_WHEN_DUE : NEXT[status],
    };
  }
  /** Nothing for a free meeting, or for one that ended before it was paid. */
  static payment(row) {
    const status = PAYMENT[row.payment],
      until = refundableUntil(row);
    if (!status || (status === 'due' && row.state !== 'held')) return undefined;
    return {
      status,
      price: Price.of(row).text,
      amount: row.amount,
      currency: row.currency,
      ...(['due', 'paid'].includes(status) &&
        until !== undefined && { refundable_until: iso(until) }),
    };
  }
}
