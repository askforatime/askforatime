import { Audience, Kind, Operation } from '../operation.js';
import { Field } from '../field.js';
import { Refusal, refuseUnless } from '../../core/refusal.js';
import { Shape } from '../shape.js';

const iso = (t) => new Date(t).toISOString();

/**
 * `invites.create`: the owner picks a few open times and gets one link that offers only those.
 * Whoever opens it lists the times with availability.list and books one with bookings.create,
 * under the usual rules for their channel. A time taken in the meantime drops out of the list.
 */
export class CreateInvite extends Operation {
  get name() {
    return 'invites.create';
  }
  get title() {
    return 'Create an invite link';
  }
  get description() {
    return 'Signs an invite that offers only the open times the owner chose, for one event type. Send its url to a guest; availability.list with the invite lists whichever of those times are still open.';
  }
  get kind() {
    return Kind.Command;
  }
  get audience() {
    return Audience.Owner;
  }
  input() {
    return [
      Field.text('event_type')
        .max(40)
        .required()
        .describe('An event type name from event-types.list.'),
      Field.instants('starts')
        .max(5)
        .required()
        .says('Choose up to five open times')
        .describe('One to five start times, each an open time listed by availability.list.'),
      Field.email('guest_email').describe(
        'Who the invite is for. The booking page fills it in; it does not restrict who may book.',
      ),
      Field.integer('days')
        .min(1)
        .max(30)
        .describe('How long the invite lasts, at most until its last time. Defaults to 7.'),
    ];
  }
  output() {
    const { object, text, number, time, link, list } = Shape;
    return object(
      {
        invite: text(),
        url: link('Send this to the guest.'),
        event_type: text(),
        minutes: number(),
        starts: list(time()),
        expires: time(),
      },
      { guest_email: text() },
    );
  }
  async handle({ event_type, starts, guest_email, days = 7 }) {
    const type = this.engine.types.bySlug(event_type);
    if (!type) throw new Refusal(404, 'Unknown event type.');
    const { slots } = await this.engine.slots(type, { only: starts });
    refuseUnless(
      slots.length === starts.length,
      409,
      'Choose times that are open: one of these is taken or outside the booking hours.',
    );
    const { invite, expires } = await this.engine.issueInvite(type, starts, guest_email, days);
    return { type, starts, guest_email, invite, expires };
  }
  present({ type, starts, guest_email, invite, expires }) {
    return {
      invite,
      url: this.engine.env.PUBLIC_ORIGIN + '/i/' + invite,
      event_type: type.slug,
      minutes: type.minutes,
      starts: starts.map(iso),
      ...(guest_email && { guest_email }),
      expires: iso(expires),
    };
  }
}
