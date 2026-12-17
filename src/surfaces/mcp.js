import { Refusal } from '../core/refusal.js';
import { Kind } from '../operations/operation.js';
import { OperationRegistry } from '../operations/registry.js';
import { NAME, VERSION } from '../version.js';
import { json, publicDocument, readJson } from './json.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

/**
 * MCP over stateless streamable HTTP at `POST /mcp`. One tool per operation, the dot written
 * as an underscore (`bookings.create` is `bookings_create`), because not every client takes dots.
 */
export class McpSurface {
  constructor({ registry, runner, env, brand }) {
    this.registry = registry;
    this.runner = runner;
    this.env = env;
    this.brand = brand;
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
          capabilities: { tools: {} },
          serverInfo: {
            name: NAME,
            title: 'Book a meeting with ' + this.brand.owner,
            version: VERSION,
          },
          instructions:
            'Call service_describe first. It explains the event types and the booking steps.',
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: this.registry.outsideWeb(actor).map((o) => McpSurface.tool(o)) });
      case 'tools/call':
        return reply(await this.call(params, actor));
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    }
  }
  static toolName(operation) {
    return operation.name.replace('.', '_');
  }
  static tool(operation) {
    return {
      name: McpSurface.toolName(operation),
      description: operation.description,
      inputSchema: OperationRegistry.inputSchema(operation),
      annotations: {
        readOnlyHint: operation.kind === Kind.Query,
        destructiveHint: operation.kind === Kind.Destructive,
      },
    };
  }
  async call({ name, arguments: input = {} }, actor) {
    const operation = this.registry.outsideWeb(actor).find((o) => McpSurface.toolName(o) === name);
    try {
      if (!operation) throw new Refusal(404, 'Unknown tool: ' + name);
      const result = await this.runner.run(operation, input, actor);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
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
      title: 'Book a meeting with ' + this.brand.owner,
      description: (
        'Check availability and book, move or cancel a meeting with ' + this.brand.owner
      ).slice(0, 100),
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
