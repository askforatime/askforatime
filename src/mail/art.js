import { picture } from '../surfaces/picture.js';
import { BANNERS } from './banners.js';

/**
 * Answers `/mail/<banner>`, or nothing for any other path. Every guest gets the same address for
 * the same picture, so opening an email tells nobody who opened it.
 */
export function mailArt(url) {
  const name = /^\/mail\/([a-z]+\.(?:gif|png))$/.exec(url.pathname)?.[1];
  if (!name || !Object.hasOwn(BANNERS, name)) return null;
  return picture(BANNERS[name], 'image/' + name.split('.')[1]);
}
