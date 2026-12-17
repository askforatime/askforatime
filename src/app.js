import { BookingEngine } from './core/engine.js';
import { Branding } from './core/branding.js';
import { Refusal, refuseUnless } from './core/refusal.js';
import { RemoteError } from './core/providers.js';
import { Actor } from './operations/actor.js';
import { OperationRegistry } from './operations/registry.js';
import { OperationRunner } from './operations/runner.js';
import { OPERATIONS } from './operations/catalog/index.js';
import { Pages } from './surfaces/pages.js';
import { HumanSurface } from './surfaces/human.js';
import { RestSurface } from './surfaces/rest.js';
import { McpSurface } from './surfaces/mcp.js';
import { A2aSurface } from './surfaces/a2a.js';
import { DiscoverySurface } from './surfaces/discovery.js';
import { SlackSurface } from './surfaces/slack/slack-surface.js';
import { SlackNotifier } from './surfaces/slack/slack-notifier.js';
import { SlackApi } from './surfaces/slack/slack-api.js';
import { refusalJson } from './surfaces/json.js';

/**
 * One owner's Ask for a time service: the engine, its operations and the surfaces that expose them.
 * `SURFACES` names the machine surfaces that are on (`api,mcp,a2a` by default; empty for none).
 * `slack` adds Tim, the Slack app; it needs `SLACK_SIGNING_SECRET` and `SLACK_BOT_TOKEN`.
 *
 * @param options.defer keeps work alive after the answer is sent (the Durable Object's waitUntil).
 * @param options.fetch replaces the fetch that reaches Slack, for tests.
 */
export class BookingApp {
  constructor(storage, env, options) {
    this.env = env;
    this.engine = new BookingEngine(storage, env, options);
    const enabled = new Set(
      (env.SURFACES ?? 'api,mcp,a2a')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    const defer = options?.defer ?? ((work) => work),
      brand = new Branding(env),
      slack =
        enabled.has('slack') && env.SLACK_SIGNING_SECRET && env.SLACK_BOT_TOKEN
          ? new SlackApi(env.SLACK_BOT_TOKEN, options?.fetch)
          : undefined,
      notifier = slack && new SlackNotifier({ engine: this.engine, slack, env, brand }),
      registry = new OperationRegistry(OPERATIONS.map((Operation) => new Operation(this.engine))),
      runner = new OperationRunner(this.engine, {
        observers: notifier ? [notifier.observe] : [],
        defer,
      }),
      parts = { engine: this.engine, env, brand, registry, runner };
    this.registry = registry;
    this.pages = new Pages(brand, env.THEME);
    this.human = new HumanSurface({ ...parts, pages: this.pages });
    this.slack = slack ? new SlackSurface({ ...parts, slack, defer }) : undefined;
    const machine = ['api', 'mcp', 'a2a'].some((name) => enabled.has(name));
    this.machine = [
      enabled.has('api') && ['api', new RestSurface(parts)],
      enabled.has('mcp') && ['mcp', new McpSurface(parts)],
      enabled.has('a2a') && ['a2a', new A2aSurface(parts)],
      machine && ['discovery', (this.discovery = new DiscoverySurface({ ...parts, enabled }))],
    ].filter(Boolean);
  }
  // The engine's read side, kept on the app for the ledger tests and for operators.
  rows(query, ...args) {
    return this.engine.rows(query, ...args);
  }
  row(id) {
    return this.engine.row(id);
  }
  available(...args) {
    return this.engine.available(...args);
  }
  alarm() {
    return this.engine.alarm();
  }
  bearer(request) {
    const header = request.headers.get('Authorization') ?? '';
    if (header.startsWith('Bearer ')) return header.slice(7);
    if (header.startsWith('Basic ')) {
      try {
        const decoded = atob(header.slice(6));
        if (decoded.startsWith('trial:')) return decoded.slice(6);
      } catch {
        return '';
      }
    }
    return '';
  }
  /** Compares two secrets through the signing key, so the comparison leaks no prefix. */
  async matches(purpose, expected, supplied) {
    if (!expected || !supplied || supplied.length > 1024) return false;
    return this.engine.authorized(
      purpose,
      supplied,
      await this.engine.signature(purpose, expected),
    );
  }
  async trialAccess(request) {
    const expected = this.env.TRIAL_ACCESS_TOKEN;
    if (!expected) return true;
    if (!this.env.TRIAL_GUEST) throw Error('Missing trial guest');
    return this.matches('trial access', expected, this.bearer(request));
  }
  async fetch(request) {
    let diagnose = false,
      machine = false;
    try {
      const url = new URL(request.url);
      refuseUnless(url.origin === this.env.PUBLIC_ORIGIN, 404, 'Page unavailable');
      // Slack signs its requests, so they skip the bearer and trial checks, and Tim throttles by
      // Slack user rather than by Slack's addresses.
      if (this.slack?.handles(url)) {
        machine = true;
        return await this.slack.fetch(request, url);
      }
      const [channel, surface] = this.machine.find(([, s]) => s.handles(url)) ?? [];
      machine = !!surface;
      refuseUnless(['GET', 'POST'].includes(request.method), 405, 'Unsupported method');
      await this.engine.throttle(
        request.method,
        request.headers.get('CF-Connecting-IP') ?? 'unknown',
        request.method === 'POST' ? 25 : 160,
      );
      const owner = await this.matches('owner access', this.env.OWNER_TOKEN, this.bearer(request));
      if (!owner && !(await this.trialAccess(request))) {
        if (machine) throw new Refusal(401, 'This calendar is in a private trial.');
        const locked = this.pages.page('Private booking trial', '', 401, {
          mood: 'gone',
          say: 'This calendar is still in a private trial.',
        });
        locked.headers.set('WWW-Authenticate', 'Basic realm="Booking trial", charset="UTF-8"');
        return locked;
      }
      if (surface) return await surface.fetch(request, url, new Actor(channel, { owner }));
      diagnose =
        !!this.env.TRIAL_ACCESS_TOKEN &&
        request.method === 'GET' &&
        !!this.human.route(url).type &&
        request.headers.get('X-Booking-Diagnostic') === '1';
      const response = await this.human.fetch(request, url);
      if (this.discovery && response.status === 200)
        response.headers.set('Link', this.discovery.link);
      return response;
    } catch (error) {
      if (machine) return refusalJson(error);
      if (error instanceof Refusal)
        return this.pages.page(error.message, '', error.status === 422 ? 400 : error.status, {
          mood: 'gone',
        });
      const response = this.pages.page(
        'Calendar temporarily unavailable',
        '<p>Please try again shortly.</p>',
        503,
        { mood: 'checking', say: "I can't reach the calendar right now." },
      );
      if (diagnose)
        response.headers.set(
          'X-Booking-Diagnostic',
          error instanceof RemoteError ? error.diagnostic : 'booking/runtime',
        );
      return response;
    }
  }
}
