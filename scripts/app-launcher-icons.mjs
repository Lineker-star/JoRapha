// Draws the phone apps' icons and splash images from one shape (the JoRapha mark: a white cross in a gold-ringed
// rounded square, as in apps/web/public/icons/icon.svg). Run after changing a colour or the shape:
//   node scripts/app-launcher-icons.mjs
// Patient app: light blue tile. CHW app: gold tile, so a CHW who has both apps tells them apart at a glance.
// Uses the sharp that Next.js already brings (no new package).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// sharp comes with Next.js (image optimisation): resolved from there.
const fromWeb = createRequire(join(root, 'apps/web/package.json'));
const sharp = createRequire(fromWeb.resolve('next/package.json'))('sharp');

const CROSS =
  'M17.2 9h5.6a1.2 1.2 0 0 1 1.2 1.2V16h5.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H24v5.8a1.2 1.2 0 0 1-1.2 1.2h-5.6a1.2 1.2 0 0 1-1.2-1.2V24h-5.8A1.2 1.2 0 0 1 9 22.8v-5.6a1.2 1.2 0 0 1 1.2-1.2H16v-5.8A1.2 1.2 0 0 1 17.2 9Z';

const THEMES = {
  patient: {
    tile: ['#7dd3fc', '#38a9ec', '#0b86cc'],
    ring: ['#ffe39a', '#f0b429'],
    dot: ['#ffe39a', '#f0b429'],
  },
  chw: {
    tile: ['#f8d77a', '#e8b23a', '#c9921c'],
    ring: ['#ffffff', '#e0f2fe'],
    dot: ['#7dd3fc', '#0b86cc'],
  },
};

const defs = (th) => `<defs>
  <linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${th.tile[0]}"/><stop offset="0.55" stop-color="${th.tile[1]}"/><stop offset="1" stop-color="${th.tile[2]}"/></linearGradient>
  <linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${th.ring[0]}"/><stop offset="1" stop-color="${th.ring[1]}"/></linearGradient>
  <linearGradient id="d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${th.dot[0]}"/><stop offset="1" stop-color="${th.dot[1]}"/></linearGradient>
</defs>`;

// The mark on a 40x40 grid: ring, cross, dot.
const mark = (fill = '#fff', ring = 'url(#r)', dot = 'url(#d)') =>
  `<rect x="3" y="3" width="34" height="34" rx="7.5" fill="none" stroke="${ring}" stroke-width="1.3"/>` +
  `<path d="${CROSS}" fill="${fill}"/><circle cx="29.6" cy="10.4" r="3.1" fill="${dot}"/>`;

const svg = (body, th) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="1024" height="1024">${defs(th)}${body}</svg>`;

// Android keeps only the centre 66% of an adaptive icon visible: the mark is scaled into that circle.
const inSafeZone = (body) =>
  `<g transform="translate(20 20) scale(0.6) translate(-20 -20)">${body}</g>`;

async function png(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, await sharp(Buffer.from(text)).png({ compressionLevel: 9 }).toBuffer());
  console.log('wrote', file.slice(root.length + 1));
}

for (const [app, th] of Object.entries(THEMES)) {
  const dir = join(root, 'apps', app, 'assets/images');
  // Full icon (iOS, older Android): the tile fills the square; iOS rounds the corners itself.
  await png(
    join(dir, 'icon.png'),
    svg(`<rect width="40" height="40" fill="url(#t)"/>${inSafeZone(mark())}`, th),
  );
  // Adaptive icon: gradient background layer, transparent foreground layer.
  await png(
    join(dir, 'adaptive-background.png'),
    svg(`<rect width="40" height="40" fill="url(#t)"/>`, th),
  );
  await png(join(dir, 'adaptive-icon.png'), svg(inSafeZone(mark()), th));
  // Android 13 themed icons: one colour, the system tints it.
  await png(join(dir, 'monochrome-icon.png'), svg(inSafeZone(mark('#fff', '#fff', '#fff')), th));
  // Splash: the rounded tile with its mark, centred on the light blue splash background.
  await png(
    join(dir, 'splash-icon.png'),
    svg(`<rect width="40" height="40" rx="10" fill="url(#t)"/>${mark()}`, th),
  );
}
