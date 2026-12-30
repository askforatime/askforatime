import { RestSurface } from './rest.js';
import { McpSurface } from './mcp.js';
import { A2aSurface } from './a2a.js';
import { DiscoverySurface } from './discovery.js';
import { PoppySurface } from './poppy/poppy-surface.js';
import { SlackApi } from './slack/slack-api.js';
import { SlackNotifier } from './slack/slack-notifier.js';
import { SlackSurface } from './slack/slack-surface.js';

/**
 * Every machine surface `SURFACES` can turn on. Adding a surface is one entry here; the app,
 * its gates and its error handling stay as they are.
 *
 * An entry is `{ name, create(parts), listed? }`:
 * - `name` is the word in `SURFACES` and the Actor channel of its callers.
 * - `create(parts)` gets `{ engine, env, brand, registry, runner, enabled, options }` and returns
 *   the surface, or nothing when a setting it needs is missing.
 * - `listed` puts it in the discovery catalog, which is served while any listed surface is on.
 *
 * A surface is `{ handles(url), fetch(request, url, actor) }`. One that proves each request
 * itself, such as a signed webhook, sets `verifiesRequests`: the app then leaves out the owner
 * token, the private trial gate and the address throttle, and passes no actor. One whose
 * protocol sends reads as `POST` sets `readsByPost`, for the throttle that allows them. One whose
 * protocol has its own error shape adds `refusal(error)`; otherwise a refusal the app raises
 * on its behalf (trial gate, throttle) is answered as JSON.
 *
 * A surface that keeps state of its own owns tables named after it (`poppy_*`) in the same
 * SQLite storage, and creates them itself with `CREATE TABLE IF NOT EXISTS`.
 */
export const SURFACE_CATALOG = [
  { name: 'api', listed: true, create: (parts) => new RestSurface(parts) },
  { name: 'mcp', listed: true, create: (parts) => new McpSurface(parts) },
  { name: 'a2a', listed: true, create: (parts) => new A2aSurface(parts) },
  {
    name: 'poppy',
    listed: true,
    create: (parts) => new PoppySurface({ ...parts, fetcher: parts.options?.fetcher }),
  },
  {
    // Tim in Slack. Off until both Slack secrets are set. Its notifier hears every write, on
    // any surface, so the owner and workspace guests get a DM about it.
    name: 'slack',
    create: (parts) => {
      const { env, engine, brand, runner, options } = parts;
      if (!env.SLACK_SIGNING_SECRET || !env.SLACK_BOT_TOKEN) return undefined;
      const slack = new SlackApi(env.SLACK_BOT_TOKEN, options?.fetch);
      runner.observe(new SlackNotifier({ engine, slack, env, brand }).observe);
      return new SlackSurface({ ...parts, slack, defer: runner.defer });
    },
  },
];

export const DEFAULT_SURFACES = 'api,mcp,a2a,poppy';

/**
 * The surfaces on for these settings, in catalog order, each as `[name, surface]`, with
 * discovery last. An unknown name is a configuration error, not a surface quietly left off.
 */
export function enabledSurfaces(parts, catalog = SURFACE_CATALOG) {
  const enabled = new Set(
    (parts.env.SURFACES ?? DEFAULT_SURFACES)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const name of enabled)
    if (!catalog.some((entry) => entry.name === name))
      throw Error('Unknown surface in SURFACES: ' + name);
  const on = catalog
    .filter((entry) => enabled.has(entry.name))
    .map((entry) => ({ entry, surface: entry.create({ ...parts, enabled }) }))
    .filter(({ surface }) => surface);
  const surfaces = on.map(({ entry, surface }) => [entry.name, surface]);
  let discovery;
  if (on.some(({ entry }) => entry.listed)) {
    discovery = new DiscoverySurface({ ...parts, enabled });
    surfaces.push(['discovery', discovery]);
  }
  return { surfaces, discovery };
}
