import { Refusal } from '../core/refusal.js';
import { Kind } from '../operations/operation.js';
import { OperationRegistry } from '../operations/registry.js';
import { NAME, VERSION } from '../version.js';
import { json, publicDocument, readJson, refusalJson } from './json.js';

/**
 * REST: `GET /api/v1/<operation>` reads with a query string, `POST /api/v1/<operation>`
 * runs with a JSON object. `GET /api/v1/openapi.json` is generated from the registry.
 */
export class RestSurface {
  static PREFIX = '/api/v1/';
  constructor({ registry, runner, env }) {
    this.registry = registry;
    this.runner = runner;
    this.env = env;
  }
  handles(url) {
    return url.pathname.startsWith(RestSurface.PREFIX);
  }
  async fetch(request, url, actor) {
    try {
      const name = url.pathname.slice(RestSurface.PREFIX.length);
      if (name === 'openapi.json' && request.method === 'GET')
        return publicDocument(this.openapi(actor));
      const operation = this.registry.outsideWeb(actor).find((o) => o.name === name);
      if (!operation) throw new Refusal(404, 'Unknown operation.');
      const verb = operation.kind === Kind.Query ? 'GET' : 'POST';
      if (request.method !== verb)
        return json({ error: { code: 'method', message: 'Use ' + verb + '.' } }, 405, {
          Allow: verb,
        });
      const input = verb === 'GET' ? RestSurface.query(url) : await readJson(request);
      return json(await this.runner.run(operation, input, actor));
    } catch (error) {
      return refusalJson(error);
    }
  }
  /** A query string as input: each name once. A list is written `a,b,c`. */
  static query(url) {
    const input = {};
    for (const [name, value] of url.searchParams) {
      if (name in input) throw new Refusal(422, 'Field given twice: ' + name);
      input[name] = value;
    }
    return input;
  }
  openapi(actor) {
    const paths = {};
    for (const operation of this.registry.outsideWeb(actor)) {
      const schema = OperationRegistry.inputSchema(operation),
        reads = operation.kind === Kind.Query;
      paths[RestSurface.PREFIX + operation.name] = {
        [reads ? 'get' : 'post']: {
          operationId: operation.name,
          summary: operation.description,
          ...(reads
            ? {
                parameters: Object.entries(schema.properties).map(([name, property]) => ({
                  name,
                  in: 'query',
                  required: schema.required.includes(name),
                  description: property.description,
                  schema: { type: property.type === 'integer' ? 'integer' : 'string' },
                })),
              }
            : { requestBody: { required: true, content: { 'application/json': { schema } } } }),
          ...(operation.audience === 'owner' && { security: [{ owner: [] }] }),
          responses: {
            200: {
              description: 'The result.',
              content: { 'application/json': { schema: operation.output() } },
            },
            default: { description: 'A refusal: {"error": {"code", "message", "fields"}}.' },
          },
        },
      };
    }
    return {
      openapi: '3.1.0',
      info: { title: NAME, version: VERSION },
      servers: [{ url: this.env.PUBLIC_ORIGIN }],
      paths,
      components: { securitySchemes: { owner: { type: 'http', scheme: 'bearer' } } },
    };
  }
}
