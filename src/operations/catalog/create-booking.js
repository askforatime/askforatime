import { Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal, refuseUnless } from '../../core/refusal.js';
import { BOOKING, BookingPresenter } from './booking-presenter.js';

/** `bookings.create`: take an offered time for a guest. */
export class CreateBooking extends Operation {
  get name() {
    return 'bookings.create';
  }
  get title() {
    return 'Ask for a time';
  }
  get mailsPeople() {
    return true;
  }
  get description() {
    return 'Asks for an offered time on behalf of a guest. Use it once the person has chosen a time and given the guest’s email address. It emails the guest, who confirms before anything reaches the calendar, unless the owner’s pass is sent or their rules say otherwise. A meeting with a price is confirmed by paying for it, which the guest does from that email. Safe to repeat with the same offer and input.';
  }
  get kind() {
    return Kind.Command;
  }
  input() {
    return [
      Field.text('event_type')
        .max(40)
        .required()
        .describe('The event type the offer was listed for.'),
      Field.instant('start').required().describe('One of the start times listed with the offer.'),
      Field.text('offer')
        .max(40000)
        .required()
        .describe('The offer returned by availability.list.'),
      Field.email('guest_email')
        .required()
        .says('Enter valid email addresses')
        .describe(
          'The person the meeting is for. They receive the confirmation request and the invitation.',
        ),
      Field.emails('additional_emails')
        .max(10)
        .says('Enter valid email addresses')
        .describe('Other people to invite.'),
      Field.text('note')
        .max(2000)
        .says('Please keep the discussion note under 2,000 characters')
        .describe('What the guest would like to discuss.'),
      Field.text('agent')
        .max(80)
        .describe(
          'How the calling agent names itself. Shown to the guest and the owner; it proves nothing.',
        ),
      Field.text('pass')
        .max(400)
        .describe(
          'A pass the owner issued for guest_email. Books directly, without the confirmation email. It doesn’t pay for a meeting that has a price.',
        ),
    ];
  }
  output() {
    return BOOKING;
  }
  async handle(input, actor) {
    const { types } = this.engine,
      type = types.bySlug(input.event_type);
    if (!type) throw new Refusal(404, 'Unknown event type.');
    const guest = input.guest_email,
      additional = (input.additional_emails ?? []).filter((address) => address !== guest);
    const { id } = await this.engine.book(type, {
      offer: input.offer,
      start: input.start,
      guest,
      additional,
      discussion: input.note ?? '',
      hold: await this.holds(input, actor),
      channel: actor.channel,
      agent: actor.isPerson ? '' : (input.agent ?? ''),
    });
    return this.engine.row(id);
  }
  /**
   * Whether the guest must confirm by email before the booking reaches the calendar. A person
   * follows their channel's rule (`bookings.web`, `bookings.slack`); an agent follows
   * `bookings.agents`, unless it presents a pass from the owner.
   */
  async holds(input, actor) {
    const { rules } = this.engine.types;
    const rule = actor.isPerson ? (rules[actor.channel] ?? rules.web) : rules.agents;
    refuseUnless(
      rule !== 'off',
      403,
      actor.isPerson
        ? 'This calendar takes bookings on its booking page.'
        : 'This calendar takes bookings on its booking page only.',
    );
    if (!actor.isPerson && input.pass !== undefined) {
      refuseUnless(
        await this.engine.passPermits(input.pass, input.guest_email),
        403,
        'This pass is not valid for this guest.',
      );
      return false;
    }
    return rule === 'confirm';
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
