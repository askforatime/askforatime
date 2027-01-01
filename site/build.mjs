#!/usr/bin/env node
/**
 * Builds askforatime.com into site/dist: the homepage, the guides from docs/guides/*.md, and
 * the files assistants read. The guides are written once, in Markdown, so GitHub and the site
 * show the same words.
 *
 *   node site/build.mjs            build into site/dist
 *   npx wrangler dev -c deploy/site/wrangler.jsonc   then preview at http://localhost:8787
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { motion, tim } from '../src/surfaces/tim.js';
import { esc, frontMatter, render } from './markdown.mjs';
import {
  EARLY_LIST,
  GUIDES,
  LEGAL,
  NAME,
  ORIGIN,
  REPO,
  favicon,
  page,
  signupForm,
} from './layout.mjs';
import { home } from './home.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
/** The one MCP address for every hosted link, served by the hosted Worker. */
const SHARED_MCP = 'https://mcp.askforatime.com/mcp';
/** Files the site serves as they are, and where each comes from in the repository. */
export const COPIED = {
  'fonts/baloo-2.woff2': 'assets/fonts/baloo-2.woff2',
  'fonts/nunito.woff2': 'assets/fonts/nunito.woff2',
  'card.png': 'assets/previews/card.png',
  'icon.png': 'assets/previews/icon.png',
};

/** Reads every guide, with its front matter. */
export function guides() {
  return GUIDES.map((g) => {
    const source = readFileSync(join(root, 'docs/guides', g.slug + '.md'), 'utf8'),
      { meta, body } = frontMatter(source);
    return { ...g, ...meta, source, body, path: '/guides/' + g.slug + '/' };
  });
}

/** Reads every legal page, with its front matter. */
export function legal() {
  return LEGAL.map((l) => {
    const source = readFileSync(join(root, 'docs/legal', l.slug + '.md'), 'utf8'),
      { meta, body } = frontMatter(source);
    return { ...l, ...meta, source, body };
  });
}

/** The support page, docs/support.md, served at /support/. Apple's review reads it. */
function support() {
  const { meta, body } = frontMatter(readFileSync(join(root, 'docs/support.md'), 'utf8'));
  return { slug: 'support', mood: 'asking', ...meta, body };
}

/** Where a link written for GitHub goes on the site. */
export function siteLink(href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const [path, hash = ''] = href.split('#'),
    guide = /^(?:\.\/|\.\.\/|guides\/|(?:\.\.\/)?legal\/)?([a-z-]+)\.md$/.exec(path)?.[1];
  if (guide && GUIDES.some((g) => g.slug === guide))
    return '/guides/' + guide + '/' + (hash ? '#' + hash : '');
  if (guide && (guide === 'support' || LEGAL.some((l) => l.slug === guide)))
    return '/' + guide + '/' + (hash ? '#' + hash : '');
  // Anything else is a file in the repository, relative to docs/guides/.
  const file = new URL(path, 'https://x/docs/guides/').pathname.slice(1);
  return REPO + '/blob/main/' + file + (hash ? '#' + hash : '');
}

/** A guide as Markdown for a model to read: every link works from any address. */
export function mirror(guide) {
  return (
    guide.body.trimStart().replace(/\]\(([^)\s]+)\)/g, (_, href) => {
      const target = siteLink(href);
      return '](' + (/^[/#]/.test(target) ? new URL(target, ORIGIN + guide.path) : target) + ')';
    }) +
    '\n---\n\nThis page for people: ' +
    ORIGIN +
    guide.path +
    '\n'
  );
}

/** Where a page sits in the site, for the trail search results show. */
const trail = (...steps) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [[NAME, '/'], ...steps].map(([name, path], i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: ORIGIN + path,
  })),
});

/** Who the site belongs to, on the homepage only, which is where search engines look for it. */
const WHO = [
  { '@type': 'WebSite', name: NAME, alternateName: 'askforatime.com', url: ORIGIN + '/' },
  {
    '@type': 'Organization',
    name: NAME,
    legalName: 'Novak Web Solutions, LLC',
    url: ORIGIN + '/',
    logo: ORIGIN + '/icon.png',
    email: 'hello@askforatime.com',
    sameAs: [REPO],
  },
];

function guidePage(guide, all) {
  // The page has its own heading above, so the Markdown's is left out.
  const { html, toc } = render(guide.body.replace(/^\s*# .*\n/, ''), { link: siteLink }),
    at = all.indexOf(guide),
    next = [...all.slice(at + 1), ...all.slice(0, at)].slice(0, 2);
  const body =
    '<div class="guide-head"><div class="wrap">' +
    tim(guide.mood || 'asking', 120) +
    '<div class="lead"><p class="crumbs"><a href="/guides/">Guides</a> · ' +
    (at + 1) +
    ' of ' +
    all.length +
    '</p><h1>' +
    esc(guide.title) +
    '</h1><p class="big">' +
    esc(guide.description) +
    '</p></div></div></div>' +
    '<div class="wrap guide"><nav class="toc" aria-label="Guides"><div><h2>Guides</h2><ul>' +
    all
      .map(
        (g) =>
          '<li><a href="/guides/' +
          g.slug +
          '/"' +
          (g === guide ? ' aria-current="page"' : '') +
          '>' +
          g.short +
          '</a></li>',
      )
      .join('') +
    '</ul></div><div class="contents"><h2>On this page</h2><ol>' +
    toc.map((h) => '<li><a href="#' + h.id + '">' + esc(h.text) + '</a></li>').join('') +
    '</ol></div></nav><article class="prose">' +
    html +
    '<div class="next">' +
    next
      .map(
        (g, i) =>
          '<a href="/guides/' +
          g.slug +
          '/"><span>' +
          (i ? 'Also' : 'Next') +
          '</span>' +
          esc(g.title) +
          '</a>',
      )
      .join('') +
    '</div></article></div>';
  return page({
    title: guide.title,
    searchTitle: guide.search_title && guide.search_title + ' · ' + NAME,
    description: guide.description,
    path: guide.path,
    body,
    data: [trail(['Guides', '/guides/'], [guide.title, guide.path])],
    head: '<link rel="alternate" type="text/markdown" href="/guides/' + guide.slug + '.md">',
  });
}

function guideIndex(all) {
  return page({
    title: 'Guides',
    searchTitle: 'Guides: set up, connect and share your booking link · ' + NAME,
    description:
      'How to get your own booking link, run it yourself, connect Claude or ChatGPT, share it, and build on it.',
    path: '/guides/',
    data: [trail(['Guides', '/guides/'])],
    bodyClass: 'index',
    body:
      '<div class="guide-head"><div class="wrap">' +
      tim('found', 120) +
      '<div class="lead"><h1>Guides</h1><p class="big">Everything from getting your link to letting assistants book with you.</p></div></div></div>' +
      '<section class="wrap block"><ul class="grid two">' +
      all
        .map(
          (g) =>
            '<li class="card"><h3><a href="/guides/' +
            g.slug +
            '/">' +
            esc(g.title) +
            '</a></h3><p>' +
            esc(g.description) +
            '</p></li>',
        )
        .join('') +
      '</ul></section>',
  });
}

/** One readable column: the privacy policy, the terms and the support page. */
function columnPage(doc) {
  const { html } = render(doc.body.replace(/^\s*# .*\n/, ''), { link: siteLink });
  return page({
    title: doc.title,
    description: doc.description,
    path: '/' + doc.slug + '/',
    body:
      '<div class="guide-head"><div class="wrap">' +
      tim(doc.mood || 'checking', 120) +
      '<div class="lead"><h1>' +
      esc(doc.title) +
      '</h1><p class="big">' +
      esc(doc.description) +
      '</p>' +
      (doc.updated ? '<p class="crumbs">Last updated ' + esc(doc.updated) + '</p>' : '') +
      '</div></div></div>' +
      '<div class="wrap legal"><article class="prose">' +
      html +
      '</article></div>',
  });
}

function notFound() {
  return page({
    title: 'Page not found',
    description: 'There is no page at this address.',
    path: '/404',
    listed: false,
    body:
      '<section class="wrap block closing">' +
      tim('gone', 140) +
      '<div><h2>I looked everywhere.</h2><p class="big">There is no page at this address.</p><p class="actions"><a class="btn" href="/">Back to the start</a><a class="link" href="/guides/">See the guides</a></p></div></section>',
  });
}

/** The early list: the form, and the two pages the form's answer leads to. */
function earlyList() {
  const screen = (path, mood, title, text, extra = '') =>
    page({
      listed: path === EARLY_LIST,
      title,
      description: 'Hear the day the hosted Ask for a time opens.',
      path,
      body:
        '<section class="wrap block closing">' +
        tim(mood, 140) +
        '<div class="lead"><h1 class="small">' +
        title +
        '</h1><p class="big">' +
        text +
        '</p>' +
        extra +
        '</div></section>',
    });
  return {
    'early-list/index.html': screen(
      EARLY_LIST,
      'asking',
      'Join the early list',
      'The hosted Ask for a time is opening soon: your own link at askforatime.com, $0.99 to try, then $1.99 a month or $19.99 a year. Leave your email and Tim will write once, the day it opens.',
      signupForm('Count me in') +
        '<p>Can\'t wait? <a href="/guides/self-host/">Run it yourself</a>, free.</p>',
    ),
    'early-list/thanks/index.html': screen(
      EARLY_LIST + 'thanks/',
      'booked',
      'You’re on the list!',
      'Tim will email you the day the hosted service opens. That’s the only email you’ll get.',
      '<p class="actions"><a class="btn quiet" href="/">Back to the start</a></p>',
    ),
    'early-list/oops/index.html': screen(
      EARLY_LIST + 'oops/',
      'gone',
      'That didn’t go through',
      'Check the address and try again in a minute.',
      signupForm('Try again'),
    ),
  };
}

/** The site for a model that reads text, pointing at each guide's Markdown. */
function llms(all) {
  return [
    '# ' + NAME,
    '',
    '> A booking link that works for people and for their AI assistants. The owner shares one link. A guest picks an open time on a page, or their assistant finds one and asks for it.',
    '',
    'To book with someone who has a link ending in askforatime.com, use this MCP server. It needs no account or key:',
    '',
    '- MCP (streamable HTTP): ' + SHARED_MCP,
    "- Each tool takes `calendar`, the person's booking link, such as sam.askforatime.com. Call `service_describe` first.",
    '- Without MCP, use the link itself: its REST API is described at /api/v1/openapi.json, and /llms.txt on the link says how to book.',
    '- A time an assistant asks for is held, not booked, until the guest confirms from an email, unless the owner gave the guest a pass. Tell your person so.',
    '',
    'It is open source (MIT) and free to run yourself, on your own server with Docker or on Cloudflare. Hosted at askforatime.com it costs $1.99 a month or $19.99 a year after a $0.99 trial, plus tax (opening soon). Booking is free for guests. Made by Novak Web Solutions, LLC.',
    '',
    '## Guides',
    ...all.map(
      (g) => '- [' + g.title + '](' + ORIGIN + '/guides/' + g.slug + '.md): ' + g.description,
    ),
    '',
    '## Also',
    '- [Support](' + ORIGIN + '/support/)',
    '- [Privacy policy](' + ORIGIN + '/privacy/)',
    '- [Terms of service](' + ORIGIN + '/terms/)',
    '- [Source code](' + REPO + ')',
    '- [Early list for the hosted service](' + ORIGIN + EARLY_LIST + ')',
    '',
  ].join('\n');
}

/** Everyone may read the site: search engines, assistants and the crawlers behind both. */
const ROBOTS = 'User-agent: *\nAllow: /\n\nSitemap: ' + ORIGIN + '/sitemap.xml\n';

/** Every page search engines may list, by its canonical address. */
function sitemap(out) {
  const pages = Object.values(out)
    .map((html) => /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1])
    .filter(Boolean);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    pages.map((url) => '  <url><loc>' + url + '</loc></url>\n').join('') +
    '</urlset>\n'
  );
}

/** How an agent that knows only askforatime.com finds the shared MCP address. */
const CATALOG =
  JSON.stringify(
    {
      specVersion: '1.0',
      entries: [
        {
          identifier: 'urn:air:mcp.askforatime.com:mcp:askforatime',
          type: 'application/mcp-server-card+json',
          url: SHARED_MCP + '/server-card',
        },
      ],
    },
    null,
    2,
  ) + '\n';

const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  Permissions-Policy: interest-cohort=()
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/.well-known/ai-catalog.json
  Content-Type: application/ai-catalog+json; charset=utf-8
  Access-Control-Allow-Origin: *
`;

/** Names each guide's page as the original of its Markdown copy, so search lists the page. */
const mirrorHeaders = (all) =>
  all
    .map((g) => '/guides/' + g.slug + '.md\n  Link: <' + ORIGIN + g.path + '>; rel="canonical"\n')
    .join('');

/** Every file of the site, as { path: contents }. */
export function files() {
  const all = guides(),
    out = {
      'index.html': page({
        title: NAME,
        searchTitle: NAME + ': the booking link for people and AI assistants',
        description:
          'Share one booking link. People pick a time, or their AI assistant asks for one, and you never write back and forth. Open source and free to run yourself, or hosted.',
        data: WHO,
        path: '/',
        body: home(),
      }),
      'guides/index.html': guideIndex(all),
      '404.html': notFound(),
      'site.css': readFileSync(join(root, 'site/site.css'), 'utf8') + motion + '\n',
      'favicon.svg': favicon,
      'llms.txt': llms(all),
      'robots.txt': ROBOTS,
      '.well-known/ai-catalog.json': CATALOG,
      _headers: HEADERS + mirrorHeaders(all),
      ...earlyList(),
    };
  for (const l of legal()) out[l.slug + '/index.html'] = columnPage(l);
  out['support/index.html'] = columnPage(support());
  for (const g of all) {
    out['guides/' + g.slug + '/index.html'] = guidePage(g, all);
    out['guides/' + g.slug + '.md'] = mirror(g);
  }
  out['sitemap.xml'] = sitemap(out);
  return out;
}

export function build(dist = join(root, 'site/dist')) {
  rmSync(dist, { recursive: true, force: true });
  const out = files();
  for (const [path, contents] of Object.entries(out)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), contents);
  }
  for (const [path, source] of Object.entries(COPIED)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    copyFileSync(join(root, source), join(dist, path));
  }
  return Object.keys(out).length + Object.keys(COPIED).length;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log('Built ' + build() + ' files into site/dist.');
