import { picture } from './picture.js';
import { PREVIEWS } from './preview-art.js';

/** The wide picture a chat app shows with a link, and the icon a phone keeps for the page. */
export const CARD = {
  path: '/previews/card.png',
  width: 1200,
  height: 630,
  alt: 'Tim, the Ask for a time clock',
};
export const ICON = { path: '/apple-touch-icon.png', width: 180, height: 180 };

/** Answers the two preview pictures, or nothing for any other path. */
export function previewArt(url) {
  if (url.pathname === CARD.path) return picture(PREVIEWS.card, 'image/png');
  if (url.pathname === ICON.path) return picture(PREVIEWS.icon, 'image/png');
  return null;
}
