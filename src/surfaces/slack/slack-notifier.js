import { Tim } from './tim.js';

const EVENTS = {
  'bookings.create': 'created',
  'bookings.confirm': 'confirmed',
  'bookings.reschedule': 'moved',
  'bookings.cancel': 'cancelled',
};

/**
 * Tells people in Slack when a booking changes, whichever surface changed it. It observes the
 * operation runner, so it sees what the operations returned and decides nothing about bookings.
 *
 * - The owner (`SLACK_OWNER_USER`) hears about every change they did not make themself.
 * - A guest whose address belongs to a member of the workspace hears about a time an agent is
 *   holding for them, with a button to the manage page, where only they can confirm it. They
 *   also get their details after booking in Slack, and after confirming a hold.
 */
export class SlackNotifier {
  constructor({ engine, slack, env, brand }) {
    this.engine = engine;
    this.slack = slack;
    this.ownerMember = env.SLACK_OWNER_USER || '';
    this.brand = brand;
  }
  observe = async ({ operation, result, actor }) => {
    const event = EVENTS[operation.name];
    if (!event || !result?.booking) return;
    const row = await this.engine.managed(result.booking),
      type = this.engine.types.bySlug(result.event_type);
    if (!row || !type) return;
    const member = (await this.slack.memberByEmail(result.guest_email))?.id,
      shown =
        event === 'moved' ? { ...result, start: result.requested_start ?? result.start } : result,
      fromAgent = !!row.agent || !['web', 'slack'].includes(row.channel);
    const sends = [];
    if (this.ownerMember && !actor.owner && member !== this.ownerMember)
      sends.push(
        this.slack.post(
          this.ownerMember,
          Tim.ownerNotice(shown, { event, member, channel: actor.channel, agent: row.agent }),
        ),
      );
    if (member) {
      const guest = { owner: this.brand.owner, type, agent: row.agent };
      if (event === 'created' && result.status === 'awaiting_confirmation' && !actor.isPerson)
        sends.push(this.slack.post(member, Tim.guestHeld(result, guest)));
      else if (
        event === 'created' &&
        actor.channel === 'slack' &&
        result.status !== 'awaiting_confirmation'
      )
        sends.push(this.slack.post(member, Tim.guestConfirmed(result, guest)));
      else if (event === 'confirmed' && fromAgent)
        sends.push(this.slack.post(member, Tim.guestConfirmed(result, guest)));
    }
    await Promise.allSettled(sends);
  };
}
