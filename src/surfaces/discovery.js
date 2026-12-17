import { publicDocument } from './json.js';

/**
 * How an agent that only knows the booking host finds the rest: an AI Catalog at
 * `/.well-known/ai-catalog.json` that points at the MCP server card, the A2A agent card and
 * the OpenAPI document, and `/llms.txt` for a model that reads prose.
 */
export class DiscoverySurface {
  constructor({ engine, env, brand, enabled }) {
    this.engine = engine;
    this.env = env;
    this.brand = brand;
    this.enabled = enabled;
  }
  handles(url) {
    return ['/.well-known/ai-catalog.json', '/llms.txt'].includes(url.pathname);
  }
  /** `Link` headers for the booking pages, so a fetch of any of them leads to the catalog. */
  get link() {
    return '</.well-known/ai-catalog.json>; rel="service-desc"; type="application/ai-catalog+json"';
  }
  fetch(_request, url) {
    return url.pathname === '/llms.txt'
      ? publicDocument(this.prose(), 'text/plain')
      : publicDocument(this.catalog(), 'application/ai-catalog+json');
  }
  catalog() {
    const origin = this.env.PUBLIC_ORIGIN,
      host = new URL(origin).hostname,
      entries = [];
    if (this.enabled.has('mcp'))
      entries.push({
        identifier: 'urn:air:' + host + ':mcp:askforatime',
        type: 'application/mcp-server-card+json',
        url: origin + '/mcp/server-card',
      });
    if (this.enabled.has('a2a'))
      entries.push({
        identifier: 'urn:air:' + host + ':a2a:askforatime',
        type: 'application/a2a-agent-card+json',
        url: origin + '/.well-known/agent-card.json',
      });
    if (this.enabled.has('api'))
      entries.push({
        identifier: 'urn:air:' + host + ':openapi:askforatime',
        type: 'application/vnd.oai.openapi+json',
        url: origin + '/api/v1/openapi.json',
      });
    return { specVersion: '1.0', entries };
  }
  prose() {
    const origin = this.env.PUBLIC_ORIGIN,
      types = this.engine.types.all();
    return [
      '# Book a meeting with ' + this.brand.owner,
      '',
      '> This host books meetings on ' +
        this.brand.owner +
        "'s calendar. People use the pages; agents use the same operations over MCP, A2A, REST or Poppy.",
      '',
      '## Event types',
      ...types.map(
        (t) =>
          '- [' +
          t.title +
          '](' +
          origin +
          '/' +
          t.slug +
          '): ' +
          t.minutes +
          ' minutes, event_type `' +
          t.slug +
          '`',
      ),
      '',
      '## For agents',
      ...(this.enabled.has('mcp') ? ['- MCP (streamable HTTP): ' + origin + '/mcp'] : []),
      ...(this.enabled.has('a2a')
        ? ['- A2A agent card: ' + origin + '/.well-known/agent-card.json']
        : []),
      ...(this.enabled.has('api')
        ? ['- REST, described by OpenAPI: ' + origin + '/api/v1/openapi.json']
        : []),
      ...(this.enabled.has('poppy')
        ? ['- Personal Agent Protocol (Poppy) 1.0: ' + origin + '/.well-known/poppy.json']
        : []),
      '- Catalog of the above: ' + origin + '/.well-known/ai-catalog.json',
      '',
      'Start with the operation `service.describe`. A booking made by an agent is held until the guest confirms it from an email, unless the owner issued a pass.',
      '',
    ].join('\n');
  }
}
