import { Operation } from '../operation.js';
import { DescribeService, EVENT_TYPE } from './describe-service.js';
import { Shape } from '../shape.js';

/** `event-types.list`: the meetings that can be booked. */
export class ListEventTypes extends Operation {
  get name() {
    return 'event-types.list';
  }
  get title() {
    return 'List the meetings on offer';
  }
  get description() {
    return 'Lists the meetings that can be booked, with their length and booking page. Use it for that list alone: service.describe includes it, with the rules.';
  }
  output() {
    return Shape.object({ event_types: Shape.list(EVENT_TYPE) });
  }
  async handle() {
    return {
      event_types: this.engine.types
        .all()
        .map((t) => DescribeService.eventType(t, this.engine.env.PUBLIC_ORIGIN)),
    };
  }
}
