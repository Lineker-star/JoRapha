// Renders the JoRapha mark (apps/web/src/components/ui/Logo.tsx) to the PNG icons of the web app and the two
// phone apps. Run after changing the logo: node scripts/brand-icons.mjs (uses sharp from the web app's Next.js).
import { createRequire } from 'node:module';

const fromWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
// sharp is an optional dependency of Next.js, so it is resolved from there.
const sharp = createRequire(fromWeb.resolve('next/package.json'))('sharp');

const defs = `<defs>
  <linearGradient id="m" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#7dd3fc"/><stop offset="0.45" stop-color="#0ea5e9"/><stop offset="1" stop-color="#0279b8"/>
  </linearGradient>
  <linearGradient id="s" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0.45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
</defs>`;
const cross =
  'M17.2 9h5.6a1.2 1.2 0 0 1 1.2 1.2V16h5.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H24v5.8a1.2 1.2 0 0 1-1.2 1.2h-5.6a1.2 1.2 0 0 1-1.2-1.2V24h-5.8A1.2 1.2 0 0 1 9 22.8v-5.6a1.2 1.2 0 0 1 1.2-1.2H16v-5.8A1.2 1.2 0 0 1 17.2 9Z';
const content = `<path d="${cross}" fill="#fff"/><circle cx="31" cy="9" r="4" fill="#f97316" stroke="#fff" stroke-width="2"/>`;

/** Rounded mark, transparent corners (browser and iOS icons). */
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${defs}
  <rect width="40" height="40" rx="11" fill="url(#m)"/>
  <path d="M2 14C9 6 24 3 38 8V11C38 5 33 2 29 2H11C6 2 2 6 2 11Z" fill="url(#s)"/>${content}</svg>`;
/** Full-bleed square with the symbol in the safe zone (Android maskable / adaptive icons). */
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${defs}
  <rect width="40" height="40" fill="url(#m)"/><g transform="translate(6 6) scale(0.7)">${content}</g></svg>`;
/** Symbol only on transparent (Android adaptive foreground; the background colour comes from app.config.ts). */
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
  <g transform="translate(8 8) scale(0.6)">${content}</g></svg>`;

const jobs = [
  [rounded, 192, 'apps/web/public/icons/icon-192.png'],
  [rounded, 512, 'apps/web/public/icons/icon-512.png'],
  [square, 180, 'apps/web/public/icons/apple-touch-icon.png'],
  [square, 512, 'apps/web/public/icons/maskable-512.png'],
  [square, 1024, 'apps/patient/assets/images/icon.png'],
  [square, 1024, 'apps/chw/assets/images/icon.png'],
  [foreground, 1024, 'apps/patient/assets/images/adaptive-icon.png'],
  [foreground, 1024, 'apps/chw/assets/images/adaptive-icon.png'],
];
for (const [svg, size, out] of jobs) {
  await sharp(Buffer.from(svg), { density: (72 * size) / 40 })
    .resize(size, size)
    .png()
    .toFile(out);
  console.log(out);
}
