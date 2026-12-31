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
  },
);

/** The one shape in which a booking leaves the service, on every surface. */
export class BookingPresenter {
  constructor(engine) {
    this.engine = engine;
  }
  async present(row) {
    const type = this.engine.types.forRow(row),
      status = STATUS[row.state] ?? 'pending';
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
      manage_url: await this.engine.manageUrl(row.id),
      revision: row.revision,
      next: NEXT[status],
    };
  }
}
