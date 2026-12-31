import { face } from '../src/surfaces/tim.js';
import { esc } from './markdown.mjs';

export const ORIGIN = 'https://askforatime.com';
/** The product's name, as search engines and link previews show it. */
export const NAME = 'Ask for a time';
export const REPO = 'https://github.com/askforatime/askforatime';
/** A public link anyone may book to see how it works. Nobody attends its meetings. */
export const DEMO = 'https://demo.askforatime.com/';
/** The early list for the hosted service: a page with the form, which site/worker.js handles. */
export const EARLY_LIST = '/early-list/';

/** The early-list form. It posts without script; `website` is a field only bots fill in. */
export const signupForm = (button = 'Join the early list') =>
  '<form class="signup" method="post" action="/early-list">' +
  '<label for="email">Your email</label>' +
  '<div class="row"><input id="email" name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com">' +
  '<button class="btn" type="submit">' +
  button +
  '</button></div>' +
  '<p class="hp" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></p>' +
  '<p class="fine">One email when it opens. Nothing else, and you can leave any time.</p>' +
  '</form>';

/** The guides, in reading order. Each is docs/guides/<slug>.md, served at /guides/<slug>/. */
export const GUIDES = [
  { slug: 'hosted', short: 'Let us host it' },
  { slug: 'self-host', short: 'Run it yourself' },
  { slug: 'connect-assistants', short: 'Connect your assistant' },
  { slug: 'share-your-link', short: 'Share your link' },
  { slug: 'questions', short: 'Questions' },
  { slug: 'from-calendly', short: 'Coming from Calendly' },
  { slug: 'from-cal-com', short: 'Coming from Cal.com' },
  { slug: 'developers', short: 'For developers' },
];

/** The legal pages, each docs/legal/<slug>.md, served at /<slug>/. Google's review reads them. */
export const LEGAL = [
  { slug: 'privacy', short: 'Privacy' },
  { slug: 'terms', short: 'Terms' },
];

const logo = (size = 36) =>
  face.replace('width="28" height="28"', 'width="' + size + '" height="' + size + '"');

export function header() {
  return (
    '<header class="site"><div class="wrap bar">' +
    '<a class="logo" href="/">' +
    logo() +
    'ask for a time</a>' +
    '<nav aria-label="Main"><a href="/#how">How it works</a><a href="/#agents">For assistants</a>' +
    '<a href="/#ways">Pricing</a><a href="/guides/">Guides</a>' +
    '<a class="btn small" href="/#ways">Get your link</a></nav>' +
    '</div></header>'
  );
}

export function footer() {
  return (
    '<footer class="site"><div class="wrap cols">' +
    '<div><a class="logo" href="/">' +
    logo(28) +
    'ask for a time</a><p>Need a time? Ask Tim.</p></div>' +
    '<nav aria-label="Guides"><h2>Get Tim</h2>' +
    GUIDES.slice(0, 2)
      .map((g) => '<a href="/guides/' + g.slug + '/">' + g.short + '</a>')
      .join('') +
    '<a href="/#ways">Pricing</a></nav>' +
    '<nav aria-label="Use Tim"><h2>Use Tim</h2>' +
    GUIDES.slice(2)
      .map((g) => '<a href="/guides/' + g.slug + '/">' + g.short + '</a>')
      .join('') +
    '<a href="/llms.txt">llms.txt</a></nav>' +
    '<nav aria-label="Project"><h2>Project</h2><a href="' +
    REPO +
    '" rel="noopener">Source code</a><a href="' +
    EARLY_LIST +
    '">Early list</a>' +
    LEGAL.map((l) => '<a href="/' + l.slug + '/">' + l.short + '</a>').join('') +
    '<a href="/support/">Support</a></nav>' +
    '</div><p class="wrap fine">© 2026 Novak Web Solutions, LLC</p></footer>'
  );
}

/** The picture a shared link shows, the same one booking links show. */
const CARD = { path: '/card.png', width: 1200, height: 630, alt: 'Tim, a yellow clock, waving' };

/** Facts for search engines, as JSON-LD. It is data, not script, so the page's policy allows it. */
const facts = (data) =>
  '<script type="application/ld+json">' +
  JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c') +
  '</script>';

/**
 * One page of the site. `body` is trusted HTML built by this module's callers.
 * `searchTitle` replaces the title in the browser tab and in search results, where the page's own
 * heading ("Let us host Tim") says too little on its own. `listed: false` keeps a page out of
 * search engines and out of the site map.
 */
export function page({
  title,
  searchTitle = title + ' · ' + NAME,
  description,
  path,
  body,
  bodyClass = '',
  listed = true,
  data = [],
  head = '',
}) {
  const full = searchTitle;
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' +
    esc(full) +
    '</title><meta name="description" content="' +
    esc(description) +
    '">' +
    (listed
      ? '<link rel="canonical" href="' + ORIGIN + path + '">'
      : '<meta name="robots" content="noindex">') +
    '<meta property="og:type" content="website"><meta property="og:site_name" content="' +
    NAME +
    '"><meta property="og:title" content="' +
    esc(full) +
    '"><meta property="og:description" content="' +
    esc(description) +
    '"><meta property="og:url" content="' +
    ORIGIN +
    path +
    '"><meta property="og:image" content="' +
    ORIGIN +
    CARD.path +
    '"><meta property="og:image:width" content="' +
    CARD.width +
    '"><meta property="og:image:height" content="' +
    CARD.height +
    '"><meta property="og:image:alt" content="' +
    CARD.alt +
    '"><meta name="twitter:card" content="summary_large_image">' +
    '<meta name="theme-color" content="#FFC83D">' +
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">' +
    '<link rel="apple-touch-icon" href="/icon.png">' +
    head +
    data.map(facts).join('') +
    '<link rel="alternate" type="text/plain" href="/llms.txt" title="For AI assistants">' +
    '<link rel="preload" href="/fonts/baloo-2.woff2" as="font" type="font/woff2" crossorigin>' +
    '<link rel="stylesheet" href="/site.css"></head><body' +
    (bodyClass ? ' class="' + bodyClass + '"' : '') +
    '><a class="skip" href="#main">Skip to content</a>' +
    header() +
    '<main id="main">' +
    body +
    '</main>' +
    footer() +
    '</body></html>\n'
  );
}

export const favicon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 22 80 80"><circle cx="60" cy="62" r="36" fill="#FFC83D" stroke="#1F2340" stroke-width="5"/><circle cx="49" cy="57" r="5" fill="#1F2340"/><circle cx="71" cy="57" r="5" fill="#1F2340"/><path d="M49 70 Q60 81 71 70" fill="none" stroke="#1F2340" stroke-width="4.5" stroke-linecap="round"/></svg>\n';
