import { Operation } from '../operation.js';
import { DescribeService } from './describe-service.js';

/** `event-types.list`: the meetings that can be booked. */
export class ListEventTypes extends Operation {
  get name() {
    return 'event-types.list';
  }
  get title() {
    return 'List the meetings on offer';
  }
  get description() {
    return 'Lists the meetings that can be booked, with their length and booking page.';
  }
  async handle() {
    return {
      event_types: this.engine.types
        .all()
        .map((t) => DescribeService.eventType(t, this.engine.env.PUBLIC_ORIGIN)),
    };
  }
}
