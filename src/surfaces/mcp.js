import { Refusal } from '../core/refusal.js';
import { Kind } from '../operations/operation.js';
import { OperationRegistry } from '../operations/registry.js';
import { NAME, VERSION } from '../version.js';
import { PAGE, PAGE_VERSION } from './chat/page.js';
import { json, publicDocument, readJson } from './json.js';

/** An operation as the catalog's descriptions name it, such as availability.list. */
const OPERATION_NAMES = /\b(service|event-types|availability|bookings|passes|invites)\.[a-z]+\b/g;

/** The most messages one request may carry, so one request can't stand for hundreds. */
const MAX_BATCH = 20;
/**
 * The page chat apps show for a tool's result (MCP Apps). Its address changes when it does, and
 * an older address answers with today's page, so an old conversation still opens.
 */
const VIEW = 'ui://askforatime/view-';
const VIEW_TYPE = 'text/html;profile=mcp-app';
const VIEWED = new Set([
  'availability.list',
  'bookings.create',
  'bookings.get',
  'bookings.reschedule',
  'bookings.cancel',
]);
const VIEW_META = {
  ui: {
    prefersBorder: true,
    // Everything is inside the page. Claude's own typeface is the one thing it may load.
    csp: { connectDomains: [], resourceDomains: ['https://assets.claude.ai'] },
  },
};
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

/**
 * MCP over stateless streamable HTTP at `POST /mcp`. One tool per operation, the dot written
 * as an underscore (`bookings.create` is `bookings_create`), because not every client takes dots.
 */
export class McpSurface {
  /**
   * How to book, told once when an assistant connects. Directories refuse a service that sends
   * instructions inside its answers, so service_describe leaves them out here.
   */
  static BOOKING_NOTE =
    'To book: call service_describe, then availability_list with an event type. Let the person choose a time and ask for the guest’s email address. Then call bookings_create with the offer, the chosen start and that address. When service_describe says from_agents is confirm, the guest gets an email and nothing is on the calendar until they confirm there, so say so. Keep the booking token: bookings_get, bookings_reschedule and bookings_cancel take it. ';
  /** Both addresses say this, so an assistant doesn't read out what its person is looking at. */
  static PICKER_NOTE =
    'Some chat apps show availability_list as a time picker and a booking as a card. There, let the person pick instead of listing the times again. The picker turns the weeks itself, so list once, without a week: it opens on the first week with times. They choose a time by sending a message.';
  constructor({ registry, runner, env, brand }) {
    this.registry = registry;
    this.runner = runner;
    this.env = env;
    this.brand = brand;
  }
  /** Every call is a POST, reads included, so the app gives this surface the reading allowance. */
  get readsByPost() {
    return true;
  }
  get title() {
    return 'Book a meeting with ' + this.brand.owner;
  }
  get description() {
    return 'Check availability and book, move or cancel a meeting with ' + this.brand.owner;
  }
  get instructions() {
    return McpSurface.BOOKING_NOTE + McpSurface.PICKER_NOTE;
  }
  tools(actor) {
    return this.registry.outsideWeb(actor).map((o) => McpSurface.tool(o));
  }
  handles(url) {
    return url.pathname === '/mcp' || url.pathname === '/mcp/server-card';
  }
  async fetch(request, url, actor) {
    if (url.pathname === '/mcp/server-card')
      return publicDocument(this.card(), 'application/mcp-server-card+json');
    if (request.method !== 'POST')
      return json(
        { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST.' } },
        405,
        { Allow: 'POST' },
      );
    let message;
    try {
      message = await readJson(request);
    } catch (error) {
      return json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: error.message } },
        error.status ?? 400,
      );
    }
    if (Array.isArray(message) && message.length > MAX_BATCH)
      return json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Send at most ' + MAX_BATCH + ' messages at once.' },
        },
        400,
      );
    if (Array.isArray(message)) {
      const answers = (await Promise.all(message.map((m) => this.answer(m, actor)))).filter(
        Boolean,
      );
      return answers.length ? json(answers) : new Response(null, { status: 202 });
    }
    const answer = await this.answer(message, actor);
    return answer ? json(answer) : new Response(null, { status: 202 });
  }
  async answer(message, actor) {
    const { id, method, params = {} } = message ?? {};
    if (typeof method !== 'string')
      return {
        jsonrpc: '2.0',
        id: id ?? null,
        error: { code: -32600, message: 'Invalid request' },
      };
    if (id === undefined) return undefined;
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: VERSIONS.includes(params.protocolVersion)
            ? params.protocolVersion
            : VERSIONS[0],
          capabilities: {
            tools: {},
            resources: {},
            extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [VIEW_TYPE] } },
          },
          serverInfo: {
            name: NAME,
            title: this.title,
            version: VERSION,
          },
          instructions: this.instructions,
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: this.tools(actor) });
      case 'tools/call':
        return reply(await this.call(params, actor));
      case 'resources/list':
        return reply({ resources: [McpSurface.view()] });
      case 'resources/templates/list':
        return reply({ resourceTemplates: [] });
      case 'resources/read':
        if (typeof params.uri !== 'string' || !params.uri.startsWith(VIEW))
          return { jsonrpc: '2.0', id, error: { code: -32002, message: 'Resource not found' } };
        return reply({
          contents: [
            { uri: params.uri, mimeType: VIEW_TYPE, text: this.viewPage(), _meta: VIEW_META },
          ],
        });
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    }
  }
  static view() {
    return {
      uri: VIEW + PAGE_VERSION,
      name: 'time-picker',
      title: 'Time picker and booking card',
      description: 'Shows open times to pick from, and a booking as it stands.',
      mimeType: VIEW_TYPE,
      _meta: VIEW_META,
    };
  }
  /**
   * How a tool, and each of its results, names the view. The spec asks for it on the tool alone
   * and in the nested key; the flat key is what the MCP Apps SDK still writes for older apps.
   */
  static viewLink() {
    const { uri } = McpSurface.view();
    return { ui: { resourceUri: uri }, 'ui/resourceUri': uri };
  }
  viewPage() {
    return this.env.THEME === 'plain'
      ? PAGE.replace('data-brand="tim"', 'data-brand="plain"')
      : PAGE;
  }
  static toolName(operation) {
    return operation.name.replace('.', '_');
  }
  /** The catalog's own words, with each operation called what it is called here. */
  static worded(value) {
    return JSON.parse(
      JSON.stringify(value).replace(OPERATION_NAMES, (name) => name.replace('.', '_')),
    );
  }
  /**
   * The annotations decide whether an assistant asks its person before a call. Anything that
   * writes says it may be destructive, because mail to a guest or a signed pass can't be undone.
   */
  static tool(operation) {
    const reads = operation.kind === Kind.Query;
    return {
      name: McpSurface.toolName(operation),
      title: operation.title,
      description: McpSurface.worded(operation.description),
      inputSchema: McpSurface.worded(OperationRegistry.inputSchema(operation)),
      outputSchema: McpSurface.worded(McpSurface.output(operation)),
      annotations: {
        title: operation.title,
        readOnlyHint: reads,
        destructiveHint: !reads,
        openWorldHint: operation.mailsPeople,
      },
      ...(VIEWED.has(operation.name) && {
        _meta: McpSurface.viewLink(),
      }),
    };
  }
  /** An operation's answer without the booking steps, which are in the instructions. */
  static output(operation) {
    const { properties, ...rest } = operation.output(),
      { how_to_book: _, ...kept } = properties;
    return { ...rest, properties: kept };
  }
  run(operation, input, actor) {
    return this.runner.run(operation, input, actor);
  }
  async call({ name, arguments: input = {} }, actor) {
    const operation = this.registry.outsideWeb(actor).find((o) => McpSurface.toolName(o) === name);
    try {
      if (!operation) throw new Refusal(404, 'Unknown tool: ' + name);
      const { how_to_book: _, ...result } = await this.run(operation, input, actor);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
        ...(VIEWED.has(operation.name) && { _meta: McpSurface.viewLink() }),
      };
    } catch (error) {
      const text =
        error instanceof Refusal
          ? error.message
          : 'The calendar is temporarily unavailable. Try again shortly.';
      return { content: [{ type: 'text', text }], isError: true };
    }
  }
  card() {
    const host = new URL(this.env.PUBLIC_ORIGIN).hostname;
    return {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: host.split('.').reverse().join('.') + '/askforatime',
      version: VERSION,
      title: this.title,
      description: this.description.slice(0, 100),
      remotes: [
        {
          type: 'streamable-http',
          url: this.env.PUBLIC_ORIGIN + '/mcp',
          supportedProtocolVersions: VERSIONS,
        },
      ],
    };
  }
}
