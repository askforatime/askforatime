import { Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { Shape } from '../shape.js';

/**
 * `bookings.pay`: the guest goes to pay for a held booking, which is how they confirm it.
 *
 * Web only, like `bookings.confirm`. An assistant can ask for a paid meeting, but it never gets
 * the payment page: its person opens that from the manage link and pays there themself.
 */
export class PayForBooking extends Operation {
  get name() {
    return 'bookings.pay';
  }
  get title() {
    return 'Pay for a booking';
  }
  get description() {
    return 'Opens the payment page of a held booking that costs money. Only the guest can do this, from the manage link.';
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
    return Shape.object(
      {},
      { payment_page: Shape.link('Stripe’s page. Missing when there is nothing left to pay.') },
    );
  }
  async handle({ booking }) {
    const url = await this.engine.pay(booking);
    return url ? { payment_page: url } : {};
  }
}
