import { Refusal } from '../core/refusal.js';
import { OperationRegistry } from '../operations/registry.js';
import { VERSION } from '../version.js';
import { json, publicDocument, readJson } from './json.js';

/**
 * A2A at `POST /a2a`: JSON-RPC `message/send` with one data part
 * `{"skill": "<operation>", "input": {...}}`. The answer is a finished Task that carries the
 * result as a data artifact. Tasks are not stored, so there is nothing to get or cancel later.
 */
export class A2aSurface {
  constructor({ registry, runner, env, brand }) {
    this.registry = registry;
    this.runner = runner;
    this.env = env;
    this.brand = brand;
  }
  /** Every message is a POST, reads included, so the app gives this surface the reading allowance. */
  get readsByPost() {
    return true;
  }
  handles(url) {
    return url.pathname === '/a2a' || url.pathname === '/.well-known/agent-card.json';
  }
  async fetch(request, url, actor) {
    if (url.pathname !== '/a2a') return publicDocument(this.card(actor));
    const fail = (id, code, message, status = 200) =>
      json({ jsonrpc: '2.0', id, error: { code, message } }, status);
    if (request.method !== 'POST') return fail(null, -32000, 'Use POST.', 405);
    let message;
    try {
      message = await readJson(request);
    } catch (error) {
      return fail(null, -32700, error.message, error.status ?? 400);
    }
    const { id = null, method, params } = message ?? {};
    if (method === 'tasks/get')
      return fail(
        id,
        -32001,
        'Task not found. Tasks are not kept; read the booking with bookings.get.',
      );
    if (method === 'tasks/cancel')
      return fail(id, -32002, 'Task cannot be canceled. Use bookings.cancel.');
    if (method !== 'message/send') return fail(id, -32601, 'Method not found');
    return json({ jsonrpc: '2.0', id, result: await this.send(params, actor) });
  }
  async send(params, actor) {
    const part = params?.message?.parts?.find((p) => p?.kind === 'data' && p.data?.skill),
      task = {
        kind: 'task',
        id: crypto.randomUUID(),
        contextId: params?.message?.contextId ?? crypto.randomUUID(),
      };
    const say = (state, text) => ({
      ...task,
      status: {
        state,
        message: {
          kind: 'message',
          role: 'agent',
          messageId: crypto.randomUUID(),
          parts: [{ kind: 'text', text }],
        },
      },
    });
    if (!part)
      return say(
        'rejected',
        'Send one data part: {"skill": "<operation name>", "input": {...}}. The agent card lists the skills.',
      );
    const operation = this.registry.outsideWeb(actor).find((o) => o.name === part.data.skill);
    if (!operation) return say('rejected', 'Unknown skill: ' + part.data.skill);
    try {
      const result = await this.runner.run(operation, part.data.input ?? {}, actor);
      return {
        ...task,
        status: { state: 'completed' },
        artifacts: [
          {
            artifactId: crypto.randomUUID(),
            name: operation.name,
            parts: [{ kind: 'data', data: result }],
          },
        ],
      };
    } catch (error) {
      return error instanceof Refusal
        ? say(error.status === 422 || error.status === 404 ? 'rejected' : 'failed', error.message)
        : say('failed', 'The calendar is temporarily unavailable. Try again shortly.');
    }
  }
  /** Public, so it lists guest skills only, whoever asks. */
  card() {
    return {
      protocolVersion: '0.3.0',
      name: 'Ask for a time with ' + this.brand.owner,
      description:
        'Checks availability and books, moves or cancels a meeting with ' + this.brand.owner + '.',
      url: this.env.PUBLIC_ORIGIN + '/a2a',
      preferredTransport: 'JSONRPC',
      version: VERSION,
      capabilities: { streaming: false, pushNotifications: false },
      defaultInputModes: ['application/json'],
      defaultOutputModes: ['application/json'],
      skills: this.registry.outsideWeb({ owner: false }).map((o) => ({
        id: o.name,
        name: o.name,
        description: o.description,
        tags: ['booking', 'calendar'],
        inputSchema: OperationRegistry.inputSchema(o),
      })),
    };
  }
}
