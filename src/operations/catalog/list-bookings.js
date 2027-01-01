import { Audience, Operation } from '../operation.js';
import { Field } from '../field.js';
import { BOOKING, BookingPresenter } from './booking-presenter.js';
import { BOOKING_ROWS } from '../../core/payments.js';
import { Shape } from '../shape.js';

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
  output() {
    const { object, text, list } = Shape;
    const more = object({ channel: text('How it was made, such as web or mcp.'), agent: text() });
    return object({
      bookings: list({
        ...BOOKING,
        properties: { ...BOOKING.properties, ...more.properties },
        required: [...BOOKING.required, ...more.required],
      }),
    });
  }
  async handle({ from = this.engine.now() }) {
    return this.engine.rows(
      BOOKING_ROWS + ' WHERE bookings.start>=? ORDER BY bookings.start,bookings.id LIMIT 100',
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
