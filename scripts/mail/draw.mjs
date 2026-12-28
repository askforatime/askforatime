// Draws the banners at the top of Tim's emails into assets/mail: for each scene, a GIF that
// plays Tim's own loop once and rests, and a still PNG for people who prefer reduced motion.
// Email clients drop SVG, CSS animation and web fonts, so the drawing and the words Tim says
// are pictures here; everything a guest needs to know stays live text in the email.
//
// Needs Playwright with Chromium, and ffmpeg. Neither is a dependency of this repository,
// because the drawings are committed. Run: node scripts/mail/draw.mjs
// (or name the scenes to redraw: node scripts/mail/draw.mjs unreadable)
// then: node scripts/mail/build.mjs
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANNER, SCENES } from '../../src/mail/scenes.js';
import { motion, tim } from '../../src/surfaces/tim.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../../', import.meta.url)),
  out = join(root, 'assets/mail');
const FPS = 12,
  SECONDS = 4.2;
const baloo = readFileSync(join(root, 'assets/fonts/baloo-2.woff2')).toString('base64');

const scene = ({ mood, say }) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:'Baloo 2';src:url(data:font/woff2;base64,${baloo}) format('woff2');font-weight:400 800}
*{box-sizing:border-box}body{margin:0;width:${BANNER.width}px;height:${BANNER.height}px;overflow:hidden;background:#DFF1FF;position:relative}
.cloud{position:absolute;background:#fff;border-radius:99px;opacity:.75}
.tim{position:absolute;left:34px;bottom:-9px;overflow:visible}
.say{position:absolute;left:212px;right:28px;top:0;bottom:8px;display:flex;align-items:center}
.bubble{position:relative;background:#fff;border:4px solid #1F2340;border-radius:24px;padding:15px 24px 11px;font:800 34px/1.08 'Baloo 2';letter-spacing:-.01em;color:#1F2340;text-wrap:balance}
.bubble svg{position:absolute;left:-22px;top:50%;margin-top:-13px}
${motion}
.t-booked .all,.t-booked .shadow,.t-found .all,.t-found .armR{animation-iteration-count:4}</style>
<div class="cloud" style="left:-30px;top:26px;width:92px;height:20px"></div><div class="cloud" style="left:12px;top:14px;width:44px;height:24px"></div>
<div class="cloud" style="right:-24px;bottom:22px;width:110px;height:20px"></div><div class="cloud" style="right:14px;bottom:32px;width:46px;height:24px"></div>
${tim(mood, 164)}<div class="say"><div class="bubble">${say}<svg width="24" height="26" viewBox="0 0 24 26"><path d="M18 3 L3 13 L18 23 H24 V3Z" fill="#fff"/><path d="M20 2.5 L3 13 L20 23.5" fill="none" stroke="#1F2340" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div>`;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: BANNER.width, height: BANNER.height },
  deviceScaleFactor: 2,
});
const only = process.argv.slice(2);
for (const [name, drawing] of Object.entries(SCENES)) {
  if (only.length && !only.includes(name)) continue;
  const frames = mkdtempSync(join(tmpdir(), 'tim-'));
  await page.setContent(scene(drawing));
  await page.evaluate(async () => {
    await document.fonts.ready;
    // A wrapped line leaves the bubble as wide as its limit, so fit it to the words.
    const bubble = document.querySelector('.bubble'),
      words = document.createRange();
    words.selectNodeContents(bubble.firstChild);
    const width = Math.max(...[...words.getClientRects()].map((r) => r.width));
    bubble.style.width = Math.ceil(width) + 57 + 'px';
  });
  const shoot = async (ms, file) => {
    await page.evaluate((t) => {
      for (const a of document.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = t;
      }
    }, ms);
    await page.screenshot({ path: file });
  };
  const count = Math.round(FPS * SECONDS);
  for (let i = 0; i < count; i++)
    await shoot((i * 1000) / FPS, join(frames, String(i).padStart(3, '0') + '.png'));
  const still = join(out, name + '.png');
  copyFileSync(join(frames, '000.png'), join(frames, 'still.png'));
  const palette = 'palettegen=max_colors=20:reserve_transparent=1:stats_mode=full';
  execFileSync('ffmpeg', [
    ...['-y', '-v', 'error', '-framerate', String(FPS), '-i', join(frames, '%03d.png')],
    ...[
      '-vf',
      'split[a][b];[a]' + palette + '[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    ],
    ...['-loop', '-1', join(out, name + '.gif')],
  ]);
  execFileSync('ffmpeg', [
    ...['-y', '-v', 'error', '-i', join(frames, 'still.png')],
    ...['-vf', 'split[a][b];[a]palettegen=max_colors=20[p];[b][p]paletteuse=dither=none', still],
  ]);
  rmSync(frames, { recursive: true });
}
await browser.close();
