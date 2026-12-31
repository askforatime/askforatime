import { Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal } from '../../core/refusal.js';
import { BOOKING, BookingPresenter } from './booking-presenter.js';

/** `bookings.reschedule`: move a confirmed booking to another offered time. */
export class RescheduleBooking extends Operation {
  static KEPT = 'That time is no longer available. The original booking is still scheduled.';
  get name() {
    return 'bookings.reschedule';
  }
  get title() {
    return 'Move a booking';
  }
  get mailsPeople() {
    return true;
  }
  get description() {
    return 'Moves a confirmed booking to another time. Needs an offer from availability.list called with the same booking. The original time is kept until the new one is confirmed.';
  }
  get kind() {
    return Kind.Command;
  }
  input() {
    return [
      Field.booking().required().describe('The booking token.'),
      Field.instant('start').required().describe('One of the start times listed with the offer.'),
      Field.text('offer')
        .max(40000)
        .required()
        .describe('The offer returned by availability.list for this booking.'),
    ];
  }
  output() {
    return BOOKING;
  }
  async handle({ booking, start, offer }) {
    const outcome = await this.engine.move(booking, { offer, start });
    if (outcome === 'move_conflict') throw new Refusal(409, RescheduleBooking.KEPT);
    return this.engine.row(booking.id);
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
