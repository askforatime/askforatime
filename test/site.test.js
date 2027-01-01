import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COPIED, files, guides } from '../site/build.mjs';
import { REQUEST_LIMITS } from '../src/hosted/limits.js';
import { McpSurface } from '../src/surfaces/mcp.js';
import { fixture } from './support.js';

const site = files();
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const guide = (slug) => guides().find((g) => g.slug === slug).body;
/** The first cell of each Markdown table row, mapped to the row's cells. */
const rows = (text) =>
  new Map(
    text
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) =>
        line
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim()),
      )
      .map((cells) => [cells[0], cells]),
  );

test('every link on askforatime.com leads to a page, and every anchor to a heading on it', () => {
  const ids = (html) => new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  for (const [path, html] of Object.entries(site)) {
    if (!path.endsWith('.html')) continue;
    for (const [, href] of html.matchAll(/ href="([^"]+)"/g)) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      const [target, hash] = href.split('#');
      const file = target
        ? target.replace(/^\//, '').replace(/\/$/, '/index.html').replace(/^$/, 'index.html')
        : path;
      const known = file in site || file in COPIED;
      assert.ok(known, path + ' links to ' + href + ', which the site does not have');
      if (hash) assert.ok(ids(site[file]).has(hash), path + ' links to a missing anchor ' + href);
    }
  }
});

test('the site loads nothing from another host and draws Tim from the booking pages', () => {
  for (const [path, html] of Object.entries(site)) {
    if (!path.endsWith('.html')) continue;
    assert.doesNotMatch(
      html,
      /<(script|img)[^>]+src="https?:|<link[^>]+rel="(stylesheet|preload|icon)"[^>]+href="https?:/,
      path,
    );
    assert.match(html, /class="tim t-|viewBox="20 22 80 80"/, path);
  }
  assert.match(site['site.css'], /prefers-reduced-motion/);
  assert.doesNotMatch(site['site.css'], /fonts\.googleapis|fonts\.gstatic/);
  assert.match(site['index.html'], /Need a time\?<br>Ask Tim\./);
  assert.match(site['llms.txt'], /guides\/self-host\.md/);
});

test('the developer reference lists every operation, its MCP tool and who may use it', () => {
  const f = fixture(),
    text = guide('developers');
  for (const operation of f.app.registry.all()) {
    if (operation.isWebOnly) {
      assert.match(text, new RegExp('`' + operation.name + "` is the guest's step on the web"));
      continue;
    }
    const row = rows(text).get('`' + operation.name + '`');
    assert.ok(row, 'developers.md has no row for ' + operation.name);
    assert.equal(row[1], '`' + McpSurface.toolName(operation) + '`');
    assert.equal(row[2] === 'the owner', operation.audience === 'owner', row.join(' | '));
  }
});

test('the assistant guide lists every guest tool, and says which ones change something', () => {
  const f = fixture(),
    table = rows(guide('connect-assistants'));
  for (const tool of new McpSurface({ registry: f.app.registry, env: {} }).tools({
    owner: false,
  })) {
    const row = table.get('`' + tool.name + '`');
    assert.ok(row, 'connect-assistants.md has no row for ' + tool.name);
    assert.equal(row[1], tool.annotations.readOnlyHint ? 'Reads' : 'Changes', tool.name);
  }
});

test('the limits in the developer reference are the ones the code keeps', () => {
  const table = rows(guide('developers')),
    [writes, reads] = /readsByPost \? (\d+) : (\d+)/.exec(read('src/app.js')).slice(1),
    [quarter, day] = REQUEST_LIMITS.filter((l) => l.name === 'guest').map((l) => l.most),
    held = /throttle\('hold', guest, (\d+)\)/.exec(read('src/core/engine.js'))[1];
  assert.equal(table.get('REST and A2A writes, per link and IP address')[1], writes);
  assert.equal(table.get('REST reads, per link and IP address')[1], reads);
  assert.equal(table.get('MCP calls of any kind, per link and IP address')[1], reads);
  assert.equal(table.get('Held bookings for one guest, per link')[1], held);
  assert.equal(
    table.get('Requests for one guest, through the shared address')[1],
    quarter + ', and ' + day + ' in a day',
  );
});

test('search engines get one address, one title and one description for each page', () => {
  const seen = new Set(),
    listed = [];
  for (const [path, html] of Object.entries(site)) {
    if (!path.endsWith('.html')) continue;
    const one = (pattern) => pattern.exec(html)?.[1];
    if (/<meta name="robots" content="noindex">/.test(html)) {
      assert.match(path, /^(404|early-list\/(thanks|oops)\/index)\.html$/);
      continue;
    }
    const url = one(/<link rel="canonical" href="([^"]+)"/),
      title = one(/<title>([^<]+)</),
      description = one(/<meta name="description" content="([^"]+)"/);
    assert.equal(url, 'https://askforatime.com/' + path.replace(/index\.html$/, ''), path);
    for (const text of [title, description]) {
      assert.doesNotMatch(text, /^(&#39;|&quot;)/, path + ' shows the quotes of its front matter');
      assert.ok(!seen.has(text), path + ' repeats ' + text);
      seen.add(text);
    }
    assert.equal(html.match(/<h1/g).length, 1, path + ' has one main heading');
    assert.ok(
      one(/<meta property="og:image" content="https:\/\/askforatime\.com\/([^"]+)"/) in COPIED,
    );
    for (const [, data] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g))
      assert.equal(JSON.parse(data)['@context'], 'https://schema.org', path);
    listed.push(url);
  }
  const mapped = [...site['sitemap.xml'].matchAll(/<loc>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(mapped.sort(), listed.sort());
  assert.match(site['robots.txt'], /^User-agent: \*\nAllow: \/\n/);
  assert.match(site['robots.txt'], /Sitemap: https:\/\/askforatime\.com\/sitemap\.xml/);
});

test('what assistants read names the shared address and links only to pages that exist', () => {
  const shared = 'https://mcp.askforatime.com/mcp';
  assert.ok(site['llms.txt'].includes(shared));
  assert.equal(
    JSON.parse(site['.well-known/ai-catalog.json']).entries[0].url,
    shared + '/server-card',
  );
  assert.ok(guide('connect-assistants').includes(shared));
  for (const [path, text] of Object.entries(site)) {
    if (!/\.(md|txt)$/.test(path)) continue;
    for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      assert.match(href, /^(https?:|mailto:)/, path + ' has a link that needs its own address');
      const own = /^https:\/\/askforatime\.com\/([^#]*)/.exec(href)?.[1];
      if (own !== undefined)
        assert.ok(own.replace(/(^|\/)$/, '$1index.html') in site, path + ' links to ' + href);
    }
  }
});

test('the self-host guides name every setting, policy field and secret the service reads', () => {
  const text = guide('self-host'),
    files = read('docs/self-host-files.md'),
    fields = /SCHEDULE_FIELDS = \[([^\]]+)\]/.exec(read('src/core/event-types.js'))[1];
  for (const [, name] of fields.matchAll(/'([a-z_]+)'/g))
    assert.match(text, new RegExp('`' + name + '`'), 'self-host.md does not explain ' + name);
  for (const rule of ['web', 'agents', 'slack', 'hold_minutes', 'max_holds'])
    assert.ok(text.includes('bookings.' + rule), 'self-host.md does not explain bookings.' + rule);
  const made = [
    ...read('scripts/consent/prepare_secrets.py').matchAll(/'([A-Z_]+(?:_JSON|_KEY|_TOKEN))'/g),
  ].map((m) => m[1]);
  assert.deepEqual(
    new Set(made),
    new Set([
      'OWNER_CONFIG_JSON',
      'OAUTH_CLIENTS_JSON',
      'OAUTH_GRANTS_JSON',
      'POLICY_JSON',
      'BOOKING_KEY',
      'OWNER_TOKEN',
    ]),
  );
  const secrets = rows(files);
  for (const secret of made) assert.ok(secrets.has('`' + secret + '`'), secret);
  for (const v of ['PUBLIC_ORIGIN', 'OWNER_NAME', 'MEETING_TITLE', 'PRIVACY_URL', 'SURFACES'])
    assert.ok(secrets.has('`' + v + '`'), v);
  const settings = rows(text);
  for (const v of ['SETUP_CODE', 'PUBLIC_ORIGIN', 'MEETING_TITLE', 'PRIVACY_URL', 'SURFACES'])
    assert.ok(settings.has('`' + v + '`'), v);
});

test('every page links the privacy policy and terms that Google verification reads', () => {
  for (const [path, html] of Object.entries(site)) {
    if (!path.endsWith('.html')) continue;
    assert.match(html, /href="\/privacy\/"/, path);
    assert.match(html, /href="\/terms\/"/, path);
  }
  const privacy = site['privacy/index.html'];
  assert.match(
    privacy,
    /adhere to the <a href="https:\/\/developers\.google\.com\/terms\/api-services-user-data-policy"/,
  );
  assert.match(privacy, /Limited Use requirements/);
  assert.match(privacy, /train or improve\s+generalized AI or machine-learning models/);
  for (const scope of ['calendar.events.freebusy', 'calendar.events.owned'])
    assert.match(privacy, new RegExp('<code>' + scope.replace('.', '\\.') + '</code>'), scope);
  assert.doesNotMatch(privacy, /gmail\.send/, 'the hosted service sends mail itself');
  assert.match(site['terms/index.html'], /href="\/privacy\/"/);
});

test('the support page says how to get help and who makes Tim, and every page leads to it', () => {
  const support = site['support/index.html'];
  assert.ok(support, 'there is no support page');
  const article = /<article[^>]*>([\s\S]*)<\/article>/.exec(support)[1];
  for (const href of [
    'mailto:hello@askforatime.com',
    '/guides/hosted/',
    '/guides/self-host/',
    '/privacy/',
    '/terms/',
  ])
    assert.ok(article.includes('href="' + href + '"'), 'the support page does not link ' + href);
  assert.match(article, /made by Novak Web Solutions, LLC, Texas\./);
  // One spelling of the company everywhere, as on its certificate of filing.
  for (const [path, contents] of Object.entries(site))
    assert.doesNotMatch(contents, /Novak Web Solutions(?!, LLC)/, path);
  for (const [path, html] of Object.entries(site)) {
    if (!path.endsWith('.html')) continue;
    const footer = /<footer[\s\S]*<\/footer>/.exec(html)[0];
    assert.match(footer, /href="\/support\/"/, path);
    assert.match(footer, /© 2026 Novak Web Solutions, LLC/, path);
  }
});
