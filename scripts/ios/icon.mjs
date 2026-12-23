// Draws the iPhone app's icon into apps/ios: Tim's clock face on sky blue, framed as Android's
// launcher icon frames it, and the grey version iOS colours for a tinted home screen.
// iOS rounds the corners itself, so the pictures are square and opaque.
//
// Needs Playwright with Chromium, which is not a dependency of this repository, because the
// drawings are committed. Run: node scripts/ios/icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { face, tim } from '../../src/surfaces/tim.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = fileURLToPath(
  new URL('../../apps/ios/AskForATime/Assets.xcassets/AppIcon.appiconset/', import.meta.url),
);
const SIZE = 1024;
// Android shows the middle 72 of its 108 units, with Tim scaled to 0.78 around his own centre.
const SPAN = 72 / 0.78,
  CENTRE = { x: 60, y: 62 };

const shapes = /<svg[^>]*>(.*)<\/svg>/.exec(face)?.[1],
  ticks = /<path d="M60 31[^>]*>/.exec(tim('asking'))?.[0];
if (!shapes || !ticks) throw Error('Tim is drawn differently now: update scripts/ios/icon.mjs');
const drawn = shapes + ticks;
const icon = (background, art) =>
  `<!doctype html><style>body{margin:0;background:${background}}svg{display:block}</style>` +
  `<svg width="${SIZE}" height="${SIZE}" viewBox="${CENTRE.x - SPAN / 2} ${CENTRE.y - SPAN / 2} ${SPAN} ${SPAN}">${art}</svg>`;
const icons = {
  'icon.png': icon('#DFF1FF', drawn),
  // Lines only, like Android's monochrome icon, in white because iOS tints the light parts.
  'icon-tinted.png': icon(
    '#000',
    drawn.replaceAll('#FFC83D', '#000').replaceAll('#1F2340', '#fff'),
  ),
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
for (const [name, html] of Object.entries(icons)) {
  await page.setContent(html);
  await page.screenshot({ path: join(out, name) });
}
await browser.close();

const image = (filename, more) => ({
  ...more,
  filename,
  idiom: 'universal',
  platform: 'ios',
  size: '1024x1024',
});
const contents = {
  images: [
    image('icon.png'),
    image('icon-tinted.png', {
      appearances: [{ appearance: 'luminosity', value: 'tinted' }],
    }),
  ],
  info: { author: 'xcode', version: 1 },
};
writeFileSync(join(out, 'Contents.json'), JSON.stringify(contents, null, 2) + '\n');
