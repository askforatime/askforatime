import { Audience } from './operation.js';

/** Every operation of the service, by name. Each surface lists what its caller may see. */
export class OperationRegistry {
  constructor(operations) {
    this.byName = new Map();
    for (const operation of operations) {
      if (!/^[a-z]+(-[a-z]+)*\.[a-z]+(-[a-z]+)*$/.test(operation.name))
        throw Error('Invalid operation name: ' + operation.name);
      if (this.byName.has(operation.name)) throw Error('Duplicate operation: ' + operation.name);
      this.byName.set(operation.name, operation);
    }
  }
  get(name) {
    return this.byName.get(name);
  }
  all() {
    return [...this.byName.values()];
  }
  /** What a machine surface exposes to this caller: never a web-only step, owner operations only to the owner. */
  outsideWeb(actor) {
    return this.all().filter((o) => !o.isWebOnly && (o.audience === Audience.Guest || actor.owner));
  }
  /** JSON Schema of an operation's input, shared by OpenAPI, MCP and the agent card. */
  static inputSchema(operation) {
    const fields = operation.input();
    return {
      type: 'object',
      properties: Object.fromEntries(fields.map((f) => [f.name, f.schema()])),
      required: fields.filter((f) => f.isRequired).map((f) => f.name),
      additionalProperties: false,
    };
  }
}
