import { DurableObject } from 'cloudflare:workers';
import { createService } from './service.js';

/** One SQLite-backed object holds the whole ledger, so every booking is decided in one place. */
export class BookingCalendar extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.app = createService(ctx.storage, env, { defer: (work) => ctx.waitUntil(work) });
  }
  fetch(request) {
    return this.app.fetch(request);
  }
  alarm() {
    return this.app.alarm();
  }
}
export default {
  async fetch(request, env) {
    if (env.OWNER_CONFIG_JSON && new URL(request.url).origin !== env.PUBLIC_ORIGIN)
      return new Response('Unknown host', { status: 404 });
    return env.BOOKINGS.get(env.BOOKINGS.idFromName('owner')).fetch(request);
  },
};
