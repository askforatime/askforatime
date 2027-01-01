import { Refusal } from '../core/refusal.js';
import { Audience, Kind } from './operation.js';

/**
 * Runs any operation the same way: surface, caller, the booking it names, the other fields,
 * `handle()`, then `present()`. A surface catches Refusal and translates it; nothing else is caught.
 */
export class OperationRunner {
  /**
   * @param observers called after each write that succeeds, with `{ operation, result, actor }`.
   *   They run after the answer, through `defer`, and their failures never reach the caller.
   */
  constructor(engine, { observers = [], defer = (work) => work } = {}) {
    this.engine = engine;
    this.observers = observers;
    this.defer = defer;
  }
  /**
   * @param bound records the surface already loaded itself, by field name. They come from
   *   server code only and never from the request.
   */
  async run(operation, raw, actor, { bound = {} } = {}) {
    if (operation.isWebOnly && !actor.isWeb) throw new Refusal(403, 'Permission denied.');
    if (operation.audience === Audience.Owner && !actor.owner)
      throw new Refusal(401, 'This operation needs the owner token.');
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
      throw new Refusal(422, 'Input must be an object.');
    const fields = operation.input(),
      known = new Set(fields.map((f) => f.name));
    for (const name of Object.keys(raw))
      if (!known.has(name))
        throw new Refusal(422, 'Unknown field: ' + name, { [name]: 'is not accepted' });
    const input = {};
    for (const field of fields.filter((f) => f.isRecord)) {
      const row = bound[field.name] ?? (await this.engine.managed(raw[field.name]));
      if (row) input[field.name] = row;
      else if (field.isRequired || raw[field.name] !== undefined)
        throw new Refusal(404, 'Booking not found.');
    }
    const errors = {};
    for (const field of fields.filter((f) => !f.isRecord)) {
      try {
        const value = field.read(raw[field.name]);
        if (value === undefined && field.isRequired) throw 'is required';
        if (value !== undefined) input[field.name] = value;
      } catch (reason) {
        if (typeof reason !== 'string') throw reason;
        errors[field.name] = field.complaint ?? field.name + ' ' + reason;
      }
    }
    const first = Object.values(errors)[0];
    if (first) throw new Refusal(422, first, errors);
    const result = await operation.present(await operation.handle(input, actor), actor);
    if (operation.kind !== Kind.Query) this.notify({ operation, result, actor });
    return result;
  }
  /** Adds an observer; see the constructor. */
  observe(observer) {
    this.observers.push(observer);
  }
  /** Tells the observers about a write. Its `result` may still be on its way. */
  notify(event) {
    for (const observer of this.observers)
      this.defer(
        Promise.resolve(event.result)
          .then((result) => observer({ ...event, result }))
          // Never the caller's problem, but never silent: the operation and the error's name
          // and message only, so no guest details reach the logs.
          .catch((error) =>
            console.error(
              'Observer failed after ' + event.operation.name + ':',
              error?.name ?? 'Error',
              error?.message ?? '',
            ),
          ),
      );
  }
}
