import { Refusal } from '../../core/refusal.js';
import { RemoteError } from '../../core/providers.js';
import { OperationRegistry } from '../../operations/registry.js';
import { Actor } from '../../operations/actor.js';

/**
 * The Company Agent behind the Poppy conversation endpoint. It is not a language model: it runs
 * the same operations as every other surface, asked for in a message's `data` as
 * `{"operation": "<name>", "input": {...}}`, and answers anything else by saying how to ask.
 * Asking for a person is answered with open times to meet the owner, since nobody staffs a live desk.
 */
export class CompanyAgent {
  constructor({ registry, runner, engine, brand }) {
    this.registry = registry;
    this.runner = runner;
    this.engine = engine;
    this.brand = brand;
    this.actor = new Actor('poppy');
  }
  get author() {
    return { type: 'agent', id: 'aut_scheduler', name: 'Scheduling agent for ' + this.brand.owner };
  }
  operations() {
    return this.registry.outsideWeb(this.actor).map((o) => ({
      name: o.name,
      description: o.description,
      input_schema: OperationRegistry.inputSchema(o),
    }));
  }
  say(text, data, asOf) {
    return {
      role: 'company',
      author: this.author,
      ...(asOf && { as_of_request: asOf }),
      text,
      ...(data && { data }),
    };
  }

  /** The reply to one message from the Personal Agent, or nothing for a message with only `context`. */
  async answer(message, context, who, asOf) {
    if (message.text === undefined && message.data === undefined) return undefined;
    const name = message.data?.operation;
    if (typeof name === 'string') return this.run(name, message.data.input, context, who, asOf);
    return this.say(this.introduction(), { operations: this.operations() }, asOf);
  }
  introduction() {
    const rules = this.engine.types.rules,
      types = this.engine.types.all().map((t) => t.slug + ' (' + t.minutes + ' minutes)');
    return [
      'I book meetings with ' +
        this.brand.owner +
        '. I am automated and act on structured requests only:',
      'send a message whose data is {"operation": "<name>", "input": {...}}, using an operation from data.operations.',
      'Event types: ' + types.join(', ') + '.',
      'Start with availability.list for an event type, then bookings.create with the returned offer and a start time.',
      rules.agents === 'confirm'
        ? 'The guest confirms by email before anything reaches the calendar.'
        : rules.agents === 'off'
          ? 'This calendar takes bookings on its booking page only.'
          : 'A booking goes on the calendar at once.',
      'Ask for a person (handoff) and I will offer times to meet ' + this.brand.owner + '.',
    ].join(' ');
  }
  async run(name, raw, context, who, asOf) {
    const operation = this.registry.outsideWeb(this.actor).find((o) => o.name === name);
    if (!operation)
      return this.say(
        'There is no operation named ' + name + '.',
        {
          operation: name,
          error: { code: 'not_found', message: 'Unknown operation.' },
          operations: this.operations(),
        },
        asOf,
      );
    let input = raw ?? {};
    if (input && typeof input === 'object' && !Array.isArray(input)) {
      // Context says how to show times; the verified client name says which agent booked.
      if (name === 'availability.list' && input.time_zone === undefined && context.time_zone)
        input = { ...input, time_zone: context.time_zone };
      if (name === 'bookings.create' && input.agent === undefined && who.clientName)
        input = { ...input, agent: who.clientName };
    }
    try {
      const result = await this.runner.run(operation, input, this.actor);
      return this.say(CompanyAgent.summary(name, result), { operation: name, result }, asOf);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return this.say(
        error.message,
        {
          operation: name,
          error: {
            code: error.code,
            message: error.message,
            ...(error.fields && { fields: error.fields }),
          },
        },
        asOf,
      );
    }
  }
  static summary(name, result) {
    if (name === 'availability.list')
      return result.slots.length
        ? result.slots.length +
            ' open times for ' +
            result.event_type +
            ' in week ' +
            result.week +
            ', shown in ' +
            result.time_zone +
            '. To book one, send bookings.create with this offer and one of these start times.'
        : 'No open times for ' +
            result.event_type +
            ' in week ' +
            result.week +
            '. Try a later week, up to ' +
            result.last_week +
            '.';
    if (typeof result?.next === 'string') return result.next;
    return 'Done: ' + name + '.';
  }

  /**
   * Handoff (8.9) when no one can join: say so, and offer the soonest open times to meet the
   * owner instead, with what to send to book one.
   */
  async handoff(context, asOf) {
    const owner = this.brand.owner,
      type = this.engine.types.all()[0];
    const intro = owner + ' is not available to chat live here. ';
    if (!type) return this.say(intro + 'There are no event types to book.', undefined, asOf);
    try {
      const operation = this.registry.get('availability.list');
      let result;
      for (let week = 0; week <= 1; week++) {
        result = await this.runner.run(
          operation,
          {
            event_type: type.slug,
            week,
            ...(context.time_zone && { time_zone: context.time_zone }),
          },
          this.actor,
        );
        if (result.slots.length) break;
      }
      const slots = result.slots.slice(0, 5);
      if (!slots.length)
        return this.say(
          intro +
            'There are no open times in the next two weeks. Try availability.list for a later week.',
          { operation: 'availability.list', result },
          asOf,
        );
      return this.say(
        intro +
          'The way to talk with ' +
          owner +
          ' is a ' +
          type.minutes +
          '-minute meeting. The soonest open times are in data.result.slots. ' +
          'To book one, send bookings.create with this offer, a start time and the guest_email of the person meeting ' +
          owner +
          '.',
        {
          operation: 'availability.list',
          result: { ...result, slots },
          book_with: {
            operation: 'bookings.create',
            input: {
              event_type: result.event_type,
              offer: result.offer,
              start: slots[0].start,
              guest_email: '<the user’s email>',
            },
          },
        },
        asOf,
      );
    } catch (error) {
      if (!(error instanceof Refusal) && !(error instanceof RemoteError)) throw error;
      return this.say(
        intro +
          'The calendar cannot be read right now. The booking page is ' +
          this.engine.env.PUBLIC_ORIGIN +
          '/' +
          type.slug +
          '.',
        undefined,
        asOf,
      );
    }
  }
}
