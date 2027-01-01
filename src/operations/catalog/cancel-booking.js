import { Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { BOOKING, BookingPresenter } from './booking-presenter.js';

/** `bookings.cancel`: cancel a booking, or decline one that awaits confirmation. */
export class CancelBooking extends Operation {
  get name() {
    return 'bookings.cancel';
  }
  get title() {
    return 'Cancel a booking';
  }
  get mailsPeople() {
    return true;
  }
  get description() {
    return 'Cancels a booking and removes the meeting from the calendar, or releases a time that awaits confirmation. Use it only when the person asks to cancel. It can’t be undone. A guest who paid gets the money back until the booking’s refundable_until, and not after it. Safe to repeat.';
  }
  get kind() {
    return Kind.Destructive;
  }
  input() {
    return [Field.booking().required().describe('The booking token.')];
  }
  output() {
    return BOOKING;
  }
  async handle({ booking }, actor) {
    await this.engine.cancel(booking, { byOwner: actor.owner });
    return this.engine.row(booking.id);
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
