import { BANNERS } from './banners.js';

/**
 * Answers `/mail/<banner>`, or nothing for any other path. Every guest gets the same address for
 * the same picture, so opening an email tells nobody who opened it.
 */
export function mailArt(url) {
  const name = /^\/mail\/([a-z]+\.(?:gif|png))$/.exec(url.pathname)?.[1];
  if (!name || !Object.hasOwn(BANNERS, name)) return null;
  return new Response(
    Uint8Array.from(atob(BANNERS[name]), (c) => c.charCodeAt(0)),
    {
      headers: {
        'Content-Type': 'image/' + name.split('.')[1],
        'Cache-Control': 'public, max-age=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}
