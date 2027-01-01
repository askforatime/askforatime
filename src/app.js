import { BookingEngine } from './core/engine.js';
import { Branding } from './core/branding.js';
import { Refusal, refuseUnless } from './core/refusal.js';
import { RemoteError } from './core/providers.js';
import { Actor } from './operations/actor.js';
import { OperationRegistry } from './operations/registry.js';
import { OperationRunner } from './operations/runner.js';
import { BookingPresenter } from './operations/catalog/booking-presenter.js';
import { OPERATIONS } from './operations/catalog/index.js';
import { mailArt } from './mail/art.js';
import { Pages } from './surfaces/pages.js';
import { previewArt } from './surfaces/previews.js';
import { HumanSurface } from './surfaces/human.js';
import { enabledSurfaces } from './surfaces/catalog.js';
import { refusalJson } from './surfaces/json.js';
import { markup } from './surfaces/html.js';

/**
 * One owner's Ask for a time service: the engine, its operations and the surfaces that expose them.
 * `SURFACES` names the machine surfaces that are on (`api,mcp,a2a,poppy` by default; empty for none);
 * src/surfaces/catalog.js lists them and says what a surface must provide.
 *
 * @param options.defer keeps work alive after the answer is sent (the Durable Object's waitUntil).
 * @param options.fetch replaces the fetch that reaches Slack, for tests.
 * @param options.fetcher replaces the fetch that reaches Poppy identity providers, for tests.
 * @param options.onCalendarsRead hears, after each read, which calendars could not be read.
 * @param options.surfaces replaces that catalog, for tests.
 */
export class BookingApp {
  constructor(storage, env, options) {
    this.env = env;
    this.engine = new BookingEngine(storage, env, options);
    const brand = new Branding(env),
      registry = new OperationRegistry(OPERATIONS.map((Operation) => new Operation(this.engine))),
      runner = new OperationRunner(this.engine, { defer: options?.defer }),
      parts = { engine: this.engine, env, brand, registry, runner };
    this.registry = registry;
    this.runner = runner;
    // Paying is a confirmation that no operation sees arrive, so observers are told of it here.
    this.engine.onPaid = (row) =>
      runner.notify({
        operation: registry.get('bookings.confirm'),
        result: new BookingPresenter(this.engine).present(row),
        actor: Actor.web(),
      });
    this.pages = new Pages(brand, env.THEME, env.PUBLIC_ORIGIN, () => this.engine.now());
    this.human = new HumanSurface({ ...parts, pages: this.pages });
    ({ surfaces: this.machine, discovery: this.discovery } = enabledSurfaces(
      { ...parts, options },
      options?.surfaces,
    ));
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
  /** Whether the request may pass the private trial: always, unless the trial is on. */
  async trialAccess(request) {
    const { trial } = this.engine;
    if (!trial.on) return true;
    if (!trial.hasGuest) throw Error('Missing trial guest');
    return this.matches('trial access', trial.token, this.bearer(request));
  }
  async fetch(request) {
    let diagnose = false,
      machine = false,
      surface;
    try {
      const url = new URL(request.url);
      refuseUnless(url.origin === this.env.PUBLIC_ORIGIN, 404, 'Page unavailable');
      // Mail and chat apps load pictures through shared proxies, so they skip the address throttle.
      const art =
        request.method === 'GET' && (mailArt(url) || (this.pages.branded && previewArt(url)));
      if (art) return art;
      let channel;
      [channel, surface] = this.machine.find(([, s]) => s.handles(url)) ?? [];
      machine = !!surface;
      // A surface that proves its own requests answers before the token, trial and throttle.
      if (surface?.verifiesRequests) return await surface.fetch(request, url);
      refuseUnless(['GET', 'POST'].includes(request.method), 405, 'Unsupported method');
      await this.engine.throttle(
        // Assistants send reads as POST too, and many people's come from one company's addresses.
        surface?.readsByPost ? channel : request.method,
        request.headers.get('CF-Connecting-IP') ?? 'unknown',
        request.method === 'POST' && !surface?.readsByPost ? 25 : 160,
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
        this.engine.trial.on &&
        request.method === 'GET' &&
        !!this.human.route(url).type &&
        request.headers.get('X-Booking-Diagnostic') === '1';
      const response = await this.human.fetch(request, url);
      if (this.discovery && response.status === 200)
        response.headers.set('Link', this.discovery.link);
      return response;
    } catch (error) {
      if (machine) return surface.refusal ? surface.refusal(error) : refusalJson(error);
      if (error instanceof Refusal)
        return this.pages.page(error.message, '', error.status === 422 ? 400 : error.status, {
          mood: 'gone',
        });
      const response = this.pages.page(
        'Calendar temporarily unavailable',
        markup`<p>Please try again shortly.</p>`,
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
