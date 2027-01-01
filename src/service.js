import { BookingApp } from './app.js';
import { SelfHostedOwner } from './selfhost/owner.js';

/**
 * One owner's self-hosted service, wherever it runs: `{ fetch(request), alarm() }`. A deployment
 * that gives its calendars as `OWNER_CONFIG_JSON` runs from its settings alone, as every one did
 * before the setup page. Any other is set up in the browser and keeps its settings in its storage.
 *
 * @param storage a Durable Object's storage, or src/server/storage.js.
 */
export function createService(storage, env, options) {
  return env.OWNER_CONFIG_JSON
    ? new BookingApp(storage, env, options)
    : new SelfHostedOwner(storage, env, options);
}
