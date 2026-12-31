import { Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { BOOKING, BookingPresenter } from './booking-presenter.js';

/**
 * `bookings.confirm`: the guest agrees to a booking an agent asked for.
 *
 * Web only. The step exists to prove a person holds the guest's mailbox, so the caller that
 * asked for the booking must not be able to take it.
 */
export class ConfirmBooking extends Operation {
  get name() {
    return 'bookings.confirm';
  }
  get title() {
    return 'Confirm a booking';
  }
  get description() {
    return 'Confirms a booking that awaits the guest. Only the guest can do this, from the manage link.';
  }
  get kind() {
    return Kind.Command;
  }
  get isWebOnly() {
    return true;
  }
  input() {
    return [Field.booking().required()];
  }
  output() {
    return BOOKING;
  }
  async handle({ booking }) {
    await this.engine.confirm(booking);
    return this.engine.row(booking.id);
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
