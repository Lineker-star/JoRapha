// Renders the JoRapha mark (apps/web/src/components/ui/Logo.tsx) to the PNG icons of the web app and the two
// phone apps. Run after changing the logo: node scripts/brand-icons.mjs (uses sharp from the web app's Next.js).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const fromWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
// sharp is an optional dependency of Next.js, so it is resolved from there.
const sharp = createRequire(fromWeb.resolve('next/package.json'))('sharp');

const defs = `<defs>
  <linearGradient id="m" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#2f5fe0"/><stop offset="0.55" stop-color="#1e3a8a"/><stop offset="1" stop-color="#0b1638"/>
  </linearGradient>
  <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f3d27a"/><stop offset="1" stop-color="#c8941f"/>
  </linearGradient>
</defs>`;
const cross =
  'M17.2 9h5.6a1.2 1.2 0 0 1 1.2 1.2V16h5.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H24v5.8a1.2 1.2 0 0 1-1.2 1.2h-5.6a1.2 1.2 0 0 1-1.2-1.2V24h-5.8A1.2 1.2 0 0 1 9 22.8v-5.6a1.2 1.2 0 0 1 1.2-1.2H16v-5.8A1.2 1.2 0 0 1 17.2 9Z';
const frame =
  '<rect x="3" y="3" width="34" height="34" rx="7.5" fill="none" stroke="url(#g)" stroke-width="1.3"/>';
const content = `<path d="${cross}" fill="#fff"/><circle cx="29.6" cy="10.4" r="3.1" fill="url(#g)"/>`;

/** Rounded mark, transparent corners (browser favicon and icons). */
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${defs}
  <rect width="40" height="40" rx="10" fill="url(#m)"/>${frame}${content}</svg>`;
/** Full-bleed square with the mark in the safe zone (Android maskable / adaptive icons, iOS). */
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${defs}
  <rect width="40" height="40" fill="url(#m)"/><g transform="translate(6 6) scale(0.7)">${frame}${content}</g></svg>`;
/** Symbol only on transparent (Android adaptive foreground; the background colour comes from app.config.ts). */
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${defs}
  <g transform="translate(8 8) scale(0.6)">${content}</g></svg>`;

writeFileSync(new URL('../apps/web/public/icons/icon.svg', import.meta.url), `${rounded}\n`);
console.log('apps/web/public/icons/icon.svg');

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
