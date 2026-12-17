import { Refusal } from '../core/refusal.js';
import { Conversations } from '../core/conversations.js';
import { PoppyError, PoppyIdentity } from '../core/poppy-identity.js';
import { CompanyAgent } from './company-agent.js';
import { json, publicDocument, readBody } from './json.js';

const ENDPOINT = '/poppy/conversations';
const ID = /^[A-Za-z0-9_-]{1,256}$/;
const MAX_MESSAGES = 200;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const bad = (why) => new PoppyError(400, 'invalid_request', {}, why);

/**
 * The Personal Agent Protocol 1.0 ("Poppy"): `/.well-known/poppy.json` for discovery, and signed-out
 * conversations with the Company Agent at `/poppy/conversations` (section 8). There is no sign-in:
 * this service has no accounts, so every Session stays signed out and needs no OAuth server (3.2).
 */
export class PoppySurface {
  constructor({ engine, env, brand, registry, runner, enabled, fetcher }) {
    this.engine = engine;
    this.env = env;
    this.brand = brand;
    this.enabled = enabled;
    this.host = new URL(env.PUBLIC_ORIGIN).host.toLowerCase();
    this.identity = new PoppyIdentity({
      audience: 'https://' + this.host,
      fetcher,
      clock: () => engine.now(),
    });
    this.agent = new CompanyAgent({ registry, runner, engine, brand });
    this.store = undefined;
  }
  get conversations() {
    return (this.store ??= new Conversations(this.engine.sql, () => this.engine.now()));
  }
  handles(url) {
    return (
      url.pathname === '/.well-known/poppy.json' ||
      url.pathname === ENDPOINT ||
      url.pathname.startsWith(ENDPOINT + '/')
    );
  }
  document() {
    const origin = this.env.PUBLIC_ORIGIN,
      owner = this.brand.owner,
      apis = [];
    if (this.enabled.has('api'))
      apis.push({
        type: 'openapi',
        url: origin + '/api/v1/openapi.json',
        description: 'Open times and bookings with ' + owner + ', as plain REST',
      });
    if (this.enabled.has('mcp'))
      apis.push({
        type: 'mcp',
        url: origin + '/mcp',
        description: 'The same operations as MCP tools',
      });
    return {
      protocol_version: '1.0',
      organization: { name: owner, domain: this.host },
      agent: {
        protocols: [
          {
            type: 'poppy',
            endpoint: origin + ENDPOINT,
            description:
              'Lists open times and books, moves or cancels a meeting with ' +
              owner +
              '. Asking for a person returns the soonest times to meet ' +
              owner +
              '.',
          },
        ],
      },
      ...(apis.length && { apis }),
    };
  }

  async fetch(request, url) {
    if (url.pathname === '/.well-known/poppy.json') {
      if (request.method !== 'GET') throw new Refusal(405, 'Use GET.');
      return publicDocument(this.document());
    }
    try {
      const route = PoppySurface.route(url.pathname);
      if (!route) throw new PoppyError(404, 'invalid_request', {}, 'Unknown path');
      if (request.method !== (route.action === 'events' ? 'GET' : 'POST'))
        throw new PoppyError(405, 'invalid_request', {}, 'Wrong method');
      const who = await this.identity.verify(request, url);
      if (!/^1\.\d+$/.test(request.headers.get('Poppy-Version') ?? ''))
        throw new PoppyError(400, 'version_unsupported');
      const wait = url.searchParams.get('wait');
      if (wait !== null && !/^\d+$/.test(wait)) throw bad('wait is not a whole number');
      if (route.action === 'events') {
        const row = this.conversations.owned(route.id, who);
        return json(this.conversations.read(row.id, PoppySurface.cursor(url)));
      }
      const body = await PoppySurface.body(request);
      const digest = await PoppySurface.digest(body);
      const earlier = this.conversations.earlier(who, body.id, url.pathname, digest);
      if (earlier) return this.respond(earlier.status, earlier.conversation, url);
      const [status, conversation] = await this[route.action](route.id, body, who);
      this.conversations.remember(who, body.id, url.pathname, digest, conversation, status);
      return this.respond(status, conversation, url);
    } catch (error) {
      return this.refusal(error);
    }
  }
  static route(path) {
    if (path === ENDPOINT) return { action: 'start' };
    const match =
      /^\/([A-Za-z0-9_-]{1,256})\/(messages|events|handoff|handoff\/cancel|close)$/.exec(
        path.slice(ENDPOINT.length),
      );
    if (!match) return undefined;
    return { id: match[1], action: match[2] === 'handoff/cancel' ? 'cancel' : match[2] };
  }
  static cursor(url) {
    const cursor = url.searchParams.get('cursor');
    if (cursor === null) return undefined;
    if (!ID.test(cursor)) throw new PoppyError(400, 'invalid_cursor');
    return cursor;
  }
  static async body(request) {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
      throw bad('Send application/json');
    let body;
    try {
      body = JSON.parse(await readBody(request));
    } catch (error) {
      if (error instanceof Refusal && error.status === 413)
        throw new PoppyError(413, 'invalid_request');
      throw bad('Body is not JSON');
    }
    if (!isObject(body) || typeof body.id !== 'string' || !ID.test(body.id))
      throw bad('Missing or invalid request id');
    return body;
  }
  static async digest(body) {
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(body)),
    );
    return btoa(String.fromCharCode(...new Uint8Array(hash)));
  }
  /** 201 or 202 with the conversation ID, or, with `wait`, a read of its events (8.3). */
  respond(status, conversation, url) {
    if (url.searchParams.get('wait') === null)
      return json({ conversation_id: conversation }, status);
    return json(this.conversations.read(conversation, PoppySurface.cursor(url)), status);
  }
  refusal(error) {
    if (error instanceof PoppyError)
      return json({ ...error.body(), error_description: error.message }, error.status);
    if (error instanceof Refusal && error.status === 429)
      return json({ error: 'rate_limited' }, 429, { 'Retry-After': '900' });
    if (error instanceof Refusal)
      return json({ error: error.code, error_description: error.message }, error.status);
    return json({ error: 'temporarily_unavailable' }, 503, { 'Retry-After': '30' });
  }

  /** A message as the Personal Agent may send it (8.4), reduced to the fields this service keeps. */
  static message(m) {
    if (!isObject(m) || !isObject(m.author)) throw bad('A message needs an author');
    const out = { role: 'user', author: { type: m.author.type === 'human' ? 'human' : 'agent' } };
    if (m.text !== undefined) {
      if (typeof m.text !== 'string') throw bad('text must be a string');
      out.text = m.text;
    }
    for (const field of ['data', 'context']) {
      if (m[field] === undefined) continue;
      if (!isObject(m[field])) throw bad(field + ' must be an object');
      out[field] = m[field];
    }
    if (out.text === undefined && !out.data && !out.context && !isObject(m.extensions))
      throw bad('A message needs text, data, context or extensions');
    if (out.author.type === 'agent' && typeof m.as_of_cursor === 'string')
      out.as_of_cursor = m.as_of_cursor;
    return out;
  }
  static context(stored, update) {
    const context = JSON.parse(stored);
    for (const [key, value] of Object.entries(update ?? {}))
      if (value === null) delete context[key];
      else context[key] = value;
    return context;
  }
  /** Rules shared by messages, handoff requests and cancels: open, and no Direct Conversation open (8.10, 8.12). */
  writable(id, who) {
    const row = this.conversations.owned(id, who);
    if (row.closed) throw new PoppyError(409, 'conversation_closed');
    if (row.direct)
      throw new PoppyError(409, 'direct_conversation_open', { conversation_id: row.direct });
    return row;
  }

  async start(_id, body, who) {
    let parent;
    if (body.parent_conversation_id !== undefined) {
      parent = this.conversations.owned(String(body.parent_conversation_id), who);
      if (parent.closed) throw new PoppyError(409, 'conversation_closed');
      if (parent.parent) throw bad('The parent is a Direct Conversation');
      if (parent.direct)
        throw new PoppyError(409, 'direct_conversation_open', { conversation_id: parent.direct });
    }
    // This Company Agent never asks for the User, so no event can be named here (8.10).
    if (body.user_requested_event_id !== undefined)
      throw bad('No user_requested event with that ID in the parent');
    const message = PoppySurface.message(body.message),
      context = PoppySurface.context('{}', message.context),
      reply = await this.agent.answer(message, context, who, body.id);
    const store = this.conversations,
      row = store.create(who, { parent: parent?.id });
    store.update(row.id, 'context', JSON.stringify(context));
    store.update(row.id, 'messages', 1);
    store.message(row.id, { id: body.id, ...message });
    if (reply) store.message(row.id, reply);
    if (parent) {
      store.update(parent.id, 'direct', row.id);
      store.add(parent.id, 'direct_opened', { conversation_id: row.id });
    }
    return [201, row.id];
  }
  async messages(id, body, who) {
    const row = this.writable(id, who),
      store = this.conversations;
    if (row.messages >= MAX_MESSAGES) {
      store.message(row.id, this.agent.say('This conversation is full. Start a new one.'));
      this.closeRow(row);
      throw new PoppyError(409, 'conversation_closed');
    }
    const message = PoppySurface.message(body.message),
      context = PoppySurface.context(row.context, message.context),
      reply = await this.agent.answer(message, context, who, body.id);
    store.update(row.id, 'context', JSON.stringify(context));
    store.update(row.id, 'messages', row.messages + 1);
    store.message(row.id, { id: body.id, ...message });
    if (reply) store.message(row.id, reply);
    return [202, row.id];
  }
  /** 8.9: look for a person, find none, and offer times to meet the owner instead. */
  async handoff(id, body, who) {
    const row = this.writable(id, who);
    if (row.handoff === 'pending' || row.responder === 'human') return [202, row.id];
    const reply = await this.agent.handoff(JSON.parse(row.context), body.id),
      store = this.conversations;
    store.state(row.id, { handoff: 'pending' });
    store.state(row.id, { handoff: 'none' });
    store.message(row.id, reply);
    return [202, row.id];
  }
  async cancel(id, _body, who) {
    // Handoff is never left pending here, so a cancel always finds nothing to withdraw.
    return [202, this.writable(id, who).id];
  }
  async close(id, _body, who) {
    const row = this.conversations.owned(id, who);
    if (!row.closed) this.closeRow(row);
    return [202, row.id];
  }
  closeRow(row) {
    const store = this.conversations;
    store.state(row.id, { closed: true, handoff: 'none' });
    if (row.direct) {
      const direct = store.rows('SELECT * FROM poppy_conversations WHERE id=?', row.direct)[0];
      if (direct && !direct.closed) store.state(direct.id, { closed: true, handoff: 'none' });
      store.update(row.id, 'direct', null);
      store.add(row.id, 'direct_closed', { conversation_id: row.direct });
    }
    if (row.parent) {
      const parent = store.rows('SELECT * FROM poppy_conversations WHERE id=?', row.parent)[0];
      if (parent?.direct === row.id) {
        store.update(parent.id, 'direct', null);
        store.add(parent.id, 'direct_closed', { conversation_id: row.id });
      }
    }
  }
}
