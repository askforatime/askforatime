// Draws the pictures a chat app shows beside a booking link, into assets/previews:
// card.png, Tim over the wordmark, and icon.png, his face for a home screen or a small preview.
// Everything on the card sits inside its middle square, because some apps crop it to one.
//
// Needs Playwright with Chromium, which is not a dependency of this repository, because the
// drawings are committed. Run: node scripts/previews/draw.mjs
// then: node scripts/previews/build.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD, ICON } from '../../src/surfaces/previews.js';
import { face, tim } from '../../src/surfaces/tim.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../../', import.meta.url)),
  out = join(root, 'assets/previews');
const baloo = readFileSync(join(root, 'assets/fonts/baloo-2.woff2')).toString('base64');

const cloud = (x, y, scale) =>
  `<div class="cloud" style="left:${x}px;top:${y}px;transform:scale(${scale})"><i></i><b></b></div>`;
const card = `<style>
@font-face{font-family:'Baloo 2';src:url(data:font/woff2;base64,${baloo}) format('woff2');font-weight:400 800}
body{margin:0;width:${CARD.width}px;height:${CARD.height}px;overflow:hidden;background:#DFF1FF;position:relative}
.cloud{position:absolute;width:220px;height:92px;opacity:.75}
.cloud i,.cloud b{position:absolute;background:#fff;border-radius:99px}
.cloud i{left:0;bottom:0;width:220px;height:48px}.cloud b{left:62px;bottom:18px;width:104px;height:66px}
.tim{position:absolute;left:50%;top:14px;margin-left:-210px;overflow:visible}
p{position:absolute;left:0;right:0;top:446px;margin:0;text-align:center;font:800 88px/1 'Baloo 2';letter-spacing:-.02em;color:#1F2340}</style>
${cloud(48, 92, 1)}${cloud(-70, 420, 1.2)}${cloud(930, 60, 1.2)}${cloud(985, 400, 1)}
${tim('asking', 420)}<p>ask for a time</p>`;
const icon = `<style>body{margin:0;background:#FFC83D}svg{display:block;width:140px;height:140px;margin:20px}</style>${face}`;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [name, size, drawing] of [
  ['card', CARD, card],
  ['icon', ICON, icon],
]) {
  const page = await browser.newPage({ viewport: { width: size.width, height: size.height } });
  await page.setContent('<!doctype html><meta charset="utf-8">' + drawing);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, name + '.png') });
}
await browser.close();
