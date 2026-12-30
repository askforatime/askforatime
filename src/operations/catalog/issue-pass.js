import { Audience, Kind, Operation } from '../operation.js';
import { Field } from '../field.js';

/** `passes.issue`: let one guest's agent book directly, without the confirmation email. */
export class IssuePass extends Operation {
  get name() {
    return 'passes.issue';
  }
  get title() {
    return 'Issue a guest pass';
  }
  get description() {
    return 'Issues a pass for one guest address. An agent that presents it to bookings.create books for that guest at once. It cannot be revoked before it expires.';
  }
  get kind() {
    return Kind.Command;
  }
  get audience() {
    return Audience.Owner;
  }
  input() {
    return [
      Field.email('guest_email').required().describe('The only guest the pass books for.'),
      Field.integer('days').min(1).max(365).describe('How long the pass lasts. Defaults to 30.'),
    ];
  }
  async handle({ guest_email, days = 30 }) {
    return {
      pass: await this.engine.issuePass(guest_email, days),
      guest_email,
      expires: new Date(this.engine.now() + days * 86400000).toISOString(),
    };
  }
}
