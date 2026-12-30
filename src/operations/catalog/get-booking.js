import { Operation } from '../operation.js';
import { Field } from '../field.js';
import { BookingPresenter } from './booking-presenter.js';

/** `bookings.get`: the current state of one booking. */
export class GetBooking extends Operation {
  get name() {
    return 'bookings.get';
  }
  get title() {
    return 'Check a booking';
  }
  get description() {
    return 'Reads one booking: its status, time, meeting link once confirmed, and what happens next.';
  }
  input() {
    return [Field.booking().required().describe('The booking token returned by bookings.create.')];
  }
  async handle({ booking }) {
    return booking;
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
