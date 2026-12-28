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
import { EARLY_LIST, GUIDES, LEGAL, ORIGIN, REPO, favicon, page, signupForm } from './layout.mjs';
import { home } from './home.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Reads every guide, with its front matter. */
export function guides() {
  return GUIDES.map((g) => {
    const source = readFileSync(join(root, 'docs/guides', g.slug + '.md'), 'utf8'),
      { meta, body } = frontMatter(source);
    return { ...g, ...meta, source, body };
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
    guide = /^(?:\.\/|guides\/|legal\/)?([a-z-]+)\.md$/.exec(path)?.[1];
  if (guide && GUIDES.some((g) => g.slug === guide))
    return '/guides/' + guide + '/' + (hash ? '#' + hash : '');
  if (guide && LEGAL.some((l) => l.slug === guide))
    return '/' + guide + '/' + (hash ? '#' + hash : '');
  // Anything else is a file in the repository, relative to docs/guides/.
  const file = new URL(path, 'https://x/docs/guides/').pathname.slice(1);
  return REPO + '/blob/main/' + file + (hash ? '#' + hash : '');
}

function guidePage(guide, all) {
  const { html, toc } = render(guide.body, { link: siteLink }),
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
    description: guide.description,
    path: '/guides/' + guide.slug + '/',
    body,
  });
}

function guideIndex(all) {
  return page({
    title: 'Guides',
    description: 'Get your own link, connect your assistant and share your link.',
    path: '/guides/',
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
  const { html } = render(doc.body, { link: siteLink });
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
    '# Ask for a time',
    '',
    '> A booking link that works for people and for their AI assistants. Each link speaks MCP, OpenAPI (REST), A2A and a CLI, and describes itself at /.well-known/ai-catalog.json and /llms.txt on its own host. Bookings made by assistants are held until the guest confirms by email, unless the owner issued a pass.',
    '',
    'Free to run yourself on Cloudflare; hosted at askforatime.com for $1.99 a month or $19.99 a year after a $0.99 trial (opening soon).',
    '',
    '## Guides',
    ...all.map(
      (g) => '- [' + g.title + '](' + ORIGIN + '/guides/' + g.slug + '.md): ' + g.description,
    ),
    '',
    '## Source',
    '- [Repository](' + REPO + ')',
    '- [Early list for the hosted service](' + ORIGIN + EARLY_LIST + ')',
    '',
  ].join('\n');
}

const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  Permissions-Policy: interest-cohort=()
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`;

/** Every file of the site, as { path: contents }. */
export function files() {
  const all = guides(),
    out = {
      'index.html': page({
        title: 'Ask for a time',
        description:
          'The friendly booking link that works for people and for their AI assistants. Need a time? Ask Tim.',
        path: '/',
        body: home(),
      }),
      'guides/index.html': guideIndex(all),
      '404.html': notFound(),
      'site.css': readFileSync(join(root, 'site/site.css'), 'utf8') + motion + '\n',
      'favicon.svg': favicon,
      'llms.txt': llms(all),
      _headers: HEADERS,
      ...earlyList(),
    };
  for (const l of legal()) out[l.slug + '/index.html'] = columnPage(l);
  out['support/index.html'] = columnPage(support());
  for (const g of all) {
    out['guides/' + g.slug + '/index.html'] = guidePage(g, all);
    out['guides/' + g.slug + '.md'] = g.source;
  }
  return out;
}

export function build(dist = join(root, 'site/dist')) {
  rmSync(dist, { recursive: true, force: true });
  const out = files();
  for (const [path, contents] of Object.entries(out)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), contents);
  }
  mkdirSync(join(dist, 'fonts'), { recursive: true });
  for (const font of ['baloo-2', 'nunito'])
    copyFileSync(join(root, 'assets/fonts', font + '.woff2'), join(dist, 'fonts', font + '.woff2'));
  return Object.keys(out).length + 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log('Built ' + build() + ' files into site/dist.');
