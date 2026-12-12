#!/usr/bin/env node
/**
 * Renders `public/og.jpg`, the 1200×630 share card.
 *
 * How to run it (from the repository root):
 *
 *   node scripts/og-card.mjs
 *
 * It reads the baked world from `design/zicatela-world/.build/art/out/world-01.png`
 * (the source of the `public/world/` chunks), takes a 1:1 crop of Punta
 * Zicatela, lays the app's own Atardecer grade (the two `.world-grade` layers in
 * `src/styles.css`) and the header's type treatment over it, and screenshots the
 * throwaway page with Playwright at exactly 1200×630. The page only ever exists
 * in the browser (`page.setContent`), so no temporary HTML lands in the repo.
 *
 * Re-run it whenever the baked world changes; commit the resulting `public/og.jpg`.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { chromium } from '@playwright/test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORLD = path.join(ROOT, 'design/zicatela-world/.build/art/out/world-01.png');
const OUT = path.join(ROOT, 'public/og.jpg');

const CARD = { width: 1200, height: 630 };

/**
 * The card is a 1:1 window on the native art (the world is 4608×2048, so the
 * crop is exactly 1200×630 world pixels): the pixels on the card are the pixels
 * the map shows at zoom 1, with no resampling. The window ends at the world's
 * east edge so the Punta headland and the Arco sea stack — the two shapes that
 * say "Zicatela" — sit in the right third, with the palapa row and the people on
 * the beach crossing the middle and the break below.
 */
const CROP = { x: 3408, y: 950 };

/** The app's Atardecer grade, copied from the `.world-grade--atardecer` rules. */
const ATARDECER = {
  tint: `linear-gradient(
    180deg,
    rgb(242 140 89 / 42%) 0%,
    rgb(242 166 90 / 20%) 60%,
    rgb(23 35 51 / 18%) 100%
  )`,
  // The sea-side band the app uses now: a vertical ramp that dissolves upward
  // plus a bloom too large to trace. The old radial drew a visible disc over
  // open water, so the card must not carry it either.
  glow: [
    'radial-gradient(152% 116% at 27% 116%, rgb(244 178 106 / 4%), rgb(245 186 112 / 3.2%) 22%, rgb(245 193 117 / 2.2%) 42%, rgb(246 199 121 / 1.1%) 62%, rgb(246 205 127 / 0%) 84%)',
    'linear-gradient(to top, rgb(237 128 70 / 12%), rgb(239 143 82 / 15%) 8%, rgb(241 152 90 / 17%) 16%, rgb(242 163 99 / 14%) 26%, rgb(243 174 106 / 10.5%) 36%, rgb(244 184 112 / 7%) 46%, rgb(245 193 117 / 4%) 56%, rgb(246 200 122 / 2%) 66%, rgb(246 205 127 / 0.7%) 78%, rgb(246 210 133 / 0%) 88%)',
  ].join(', '),
};

const worldDataUri = `data:image/png;base64,${(await readFile(WORLD)).toString('base64')}`;

const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      .card {
        position: relative;
        width: ${CARD.width}px;
        height: ${CARD.height}px;
        overflow: hidden;
        background: #0a2530;
      }
      /* One art pixel per card pixel: the crop is 1:1, so nothing is resampled. */
      .world {
        position: absolute;
        inset: 0;
        background-image: url('${worldDataUri}');
        background-repeat: no-repeat;
        background-position: -${CROP.x}px -${CROP.y}px;
        image-rendering: pixelated;
      }
      /* Same two blended layers as the map: multiply warmth, screened gold glow. */
      .grade { position: absolute; inset: 0; pointer-events: none; }
      .grade--tint { mix-blend-mode: multiply; background: ${ATARDECER.tint}; }
      .grade--glow { mix-blend-mode: screen; background: ${ATARDECER.glow}; }
      /* Bottom third: just enough shadow to hold the type over the break. */
      .shade {
        position: absolute;
        inset: 0;
        background: linear-gradient(
          180deg,
          rgb(6 16 22 / 0%) 52%,
          rgb(6 16 22 / 26%) 74%,
          rgb(6 16 22 / 62%) 100%
        );
      }
      /* The app header's type treatment: system stack, sand title, quiet tagline. */
      .brand {
        position: absolute;
        left: 56px;
        bottom: 44px;
        color: #f1e4cb;
        font-family:
          system-ui,
          -apple-system,
          'Segoe UI',
          Roboto,
          'Helvetica Neue',
          sans-serif;
        text-shadow: 0 2px 14px rgb(3 12 18 / 55%);
      }
      .brand__title {
        margin: 0;
        font-size: 48px;
        font-weight: 700;
        line-height: 1.05;
        letter-spacing: 0.02em;
      }
      .brand__tagline {
        margin: 10px 0 0;
        font-size: 18px;
        font-weight: 400;
        letter-spacing: 0.01em;
        color: rgb(241 228 203 / 80%);
      }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="world"></div>
      <div class="grade grade--tint"></div>
      <div class="grade grade--glow"></div>
      <div class="shade"></div>
      <div class="brand">
        <h1 class="brand__title">PXM Explorer</h1>
        <p class="brand__tagline">Mapa ilustrado de la costa de Zicatela · Puerto Escondido</p>
      </div>
    </div>
  </body>
</html>`;

const browser = await chromium.launch();
try {
  // One CSS pixel per card pixel, and no reduced-motion or hover state to worry
  // about: the page is a static JPEG.
  const page = await browser.newPage({ viewport: CARD, deviceScaleFactor: 1 });
  page.setDefaultTimeout(15000);
  await page.setContent(html, { waitUntil: 'load' });
  // Wait for the real typeface before the screenshot, or the title could be
  // captured in a fallback face.
  await page.evaluate(() => document.fonts.ready.then(() => true));
  // 82 keeps the flat pixel-art colours clean and the card near 220 KB, well
  // under the ~300 KB where WhatsApp starts truncating the preview.
  await page.screenshot({ path: OUT, type: 'jpeg', quality: 82 });
} finally {
  await browser.close();
}

console.log(`og-card: wrote ${path.relative(ROOT, OUT)} at ${CARD.width}×${CARD.height}`);
