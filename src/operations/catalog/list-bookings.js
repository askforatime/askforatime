import { Audience, Operation } from '../operation.js';
import { Field } from '../field.js';
import { BookingPresenter } from './booking-presenter.js';

/** `bookings.list`: the owner's upcoming bookings. */
export class ListBookings extends Operation {
  get name() {
    return 'bookings.list';
  }
  get title() {
    return 'List upcoming bookings';
  }
  get description() {
    return 'Lists upcoming bookings in start order, at most 100, with the channel each came through.';
  }
  get audience() {
    return Audience.Owner;
  }
  input() {
    return [Field.instant('from').describe('Earliest start to include. Defaults to now.')];
  }
  async handle({ from = this.engine.now() }) {
    return this.engine.rows(
      'SELECT * FROM bookings WHERE start>=? ORDER BY start,id LIMIT 100',
      from,
    );
  }
  async present(rows) {
    const presenter = new BookingPresenter(this.engine);
    return {
      bookings: await Promise.all(
        rows.map(async (row) => ({
          ...(await presenter.present(row)),
          channel: row.channel,
          agent: row.agent,
        })),
      ),
    };
  }
}
