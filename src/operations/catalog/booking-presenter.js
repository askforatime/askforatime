import { MIN } from '../../core/schedule.js';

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
