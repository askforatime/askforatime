export const Kind = Object.freeze({
  Query: 'query',
  Command: 'command',
  Destructive: 'destructive',
});
export const Audience = Object.freeze({ Guest: 'guest', Owner: 'owner' });

/**
 * One capability, declared once: its name, who may call it, what it takes, what it runs and
 * what it returns. Every surface (web, REST, MCP, A2A, CLI) runs it through OperationRunner
 * and only translates its own request and response.
 */
export class Operation {
  constructor(engine) {
    this.engine = engine;
  }
  /** Lowercase words, hyphens and one dot: `bookings.create`. */
  get name() {
    throw Error('Operation has no name');
  }
  /** A few words a person reads when their assistant asks to run it: `Ask for a time`. */
  get title() {
    throw Error('Operation has no title');
  }
  get description() {
    throw Error('Operation has no description');
  }
  get kind() {
    return Kind.Query;
  }
  get audience() {
    return Audience.Guest;
  }
  /** True when running it can send mail to a guest, so it reaches beyond this service. */
  get mailsPeople() {
    return false;
  }
  /** True for a step only a person on the human surfaces may take. */
  get isWebOnly() {
    return false;
  }
  /** @returns {import('./field.js').Field[]} */
  input() {
    return [];
  }
  /** What `present()` returns, as JSON Schema: see `shape.js`. */
  output() {
    throw Error('Operation has no output');
  }
  async handle(_input, _actor) {
    throw Error('Operation does not run');
  }
  async present(result) {
    return result;
  }
}
