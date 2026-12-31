import { Branding } from '../core/branding.js';
import { Refusal } from '../core/refusal.js';
import { Actor } from '../operations/actor.js';
import { OPERATIONS } from '../operations/catalog/index.js';
import { OperationRegistry } from '../operations/registry.js';
import { json } from '../surfaces/json.js';
import { McpSurface } from '../surfaces/mcp.js';
import { guestKey } from './limits.js';
import { linkNamed } from './names.js';

/** The reserved link name the shared address uses: mcp.askforatime.com. */
export const SHARED_NAME = 'mcp';
const GUIDE = 'https://askforatime.com/guides/connect-assistants/';
/** Every operation's name and inputs. Without an engine: it is never run here. */
const REGISTRY = new OperationRegistry(OPERATIONS.map((Operation) => new Operation()));

/**
 * One MCP address for every hosted link, so a directory can list it. It offers what a link's own
 * `/mcp` offers a guest, and each tool takes one more input, `calendar`, naming the link. The
 * call then runs in that owner's own booking service (HostedOwner.ask), under its rules.
 *
 * It never contacts another host. A link elsewhere is answered with that link's own address.
 *
 * @param parts.limits `{ take(guest), giveBack(ticket) }`, see RequestLimits.
 * @param parts.alert tells the operator that the service limit was reached.
 */
export class SharedMcp extends McpSurface {
  constructor({ env, directory, owner, limits, alert, defer = (work) => work }) {
    const origin = 'https://' + SHARED_NAME + '.' + env.HOSTED_DOMAIN;
    super({
      registry: REGISTRY,
      env: { PUBLIC_ORIGIN: origin },
      brand: new Branding({ OWNER_NAME: 'Ask for a time' }),
    });
    this.key = env.HOSTED_KEY;
    this.domain = env.HOSTED_DOMAIN;
    this.directory = directory;
    this.owner = owner;
    this.limits = limits;
    this.alert = alert;
    this.defer = defer;
  }
  get title() {
    return 'Ask for a time';
  }
  get description() {
    return 'Find open times and ask for a meeting with anyone who has an Ask for a time link';
  }
  get instructions() {
    return (
      'Every tool takes calendar: the booking link of the person to meet, such as sam.' +
      this.domain +
      '. If you don’t know it, ask the person; links can’t be searched. In a pasted link, the part after /i/ is an invite and the part after /manage/ is a booking token. ' +
      McpSurface.BOOKING_NOTE +
      McpSurface.PICKER_NOTE
    );
  }
  tools(actor) {
    return super.tools(actor).map((tool) => ({
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties: {
          calendar: {
            type: 'string',
            description:
              'Whose calendar: their booking link, such as sam.' +
              this.domain +
              ', or its name, sam.',
            maxLength: 3000,
          },
          ...tool.inputSchema.properties,
        },
        required: ['calendar', ...tool.inputSchema.required],
      },
    }));
  }
  async fetch(request, url) {
    if (this.handles(url)) return super.fetch(request, url, new Actor('mcp'));
    if (url.pathname === '/' && request.method === 'GET') return Response.redirect(GUIDE, 302);
    return json({ error: { code: 'not_found', message: 'The MCP address is /mcp.' } }, 404);
  }
  /** Finds the link a call names and runs the operation there. McpSurface words the answer. */
  async run(operation, input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input))
      throw new Refusal(422, 'Input must be an object.');
    const { calendar, ...rest } = input;
    const owner = this.owner(await this.find(calendar));
    if (operation.name !== 'bookings.create')
      return SharedMcp.answer(await owner.ask(operation.name, rest));
    const ticket = await this.take(rest.guest_email);
    const answer = await owner.ask(operation.name, rest);
    // A refused request mailed nobody.
    if (answer.refusal && ticket) await this.limits.giveBack(ticket);
    return SharedMcp.answer(answer);
  }
  static answer({ result, refusal }) {
    if (refusal) throw new Refusal(refusal.status, refusal.message);
    return result;
  }
  async find(calendar) {
    if (typeof calendar !== 'string' || !calendar.trim())
      throw new Refusal(422, 'Say whose calendar: send their booking link as calendar.');
    const { name, elsewhere } = linkNamed(calendar, this.domain);
    if (elsewhere)
      throw new Refusal(
        404,
        elsewhere +
          ' is not an ' +
          this.domain +
          ' link, so it can’t be reached from here. If it runs Ask for a time, its own MCP address is https://' +
          elsewhere +
          '/mcp, which the person can add to their assistant.',
      );
    const id = name && (await this.directory.ownerOfName(name));
    if (!id)
      throw new Refusal(404, 'There’s no link by that name. Ask the person for the booking link.');
    return id;
  }
  /** Counts a request against the guest and the service. What isn't an address is left to its field. */
  async take(guestEmail) {
    const guest = await guestKey(this.key, guestEmail);
    if (!guest) return null;
    const { ticket, refused, alert } = await this.limits.take(guest);
    if (alert)
      this.defer(
        Promise.resolve()
          .then(() => this.alert())
          .catch(async (error) => {
            console.error('Limit notice not sent:', error?.diagnostic ?? error?.name);
            await this.limits.giveBack(alert);
          }),
      );
    if (refused)
      throw new Refusal(
        429,
        refused === 'guest'
          ? 'This guest has been sent several requests already. Please try again later, or book on the link itself.'
          : 'Too many requests right now. Please try again later, or book on the link itself.',
      );
    return ticket;
  }
}
