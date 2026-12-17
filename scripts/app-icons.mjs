// Renders the line icons of the web app (apps/web/src/components/ui/Icon.tsx) that the patient app uses to black PNGs;
// the app tints them. Run after adding one to the list: node scripts/app-icons.mjs (uses sharp from the web app).
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const fromWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
const sharp = createRequire(fromWeb.resolve('next/package.json'))('sharp');

const NAMES = [
  'alert',
  'badgeCheck',
  'bell',
  'building',
  'calendar',
  'chevronRight',
  'clock',
  'file',
  'flask',
  'globe',
  'grid',
  'heart',
  'home',
  'lock',
  'mapPin',
  'message',
  'phone',
  'pill',
  'plus',
  'shield',
  'stethoscope',
  'user',
  'video',
];
const source = readFileSync(
  new URL('../apps/web/src/components/ui/Icon.tsx', import.meta.url),
  'utf8',
);
const out = new URL('../apps/patient/assets/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const name of NAMES) {
  const path = new RegExp(`\\n  ${name}:\\s*'([^']+)'`).exec(source)?.[1];
  if (!path) throw new Error(`no icon ${name}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // 96 px: sharp enough for 24 to 32 dp on the densest phones.
  await sharp(Buffer.from(svg), { density: 288 })
    .resize(96, 96)
    .png({ palette: true })
    .toFile(
      new URL(`${name}.png`, out).pathname.replace(/^\/([A-Za-z]:)/, '$1').replaceAll('%20', ' '),
    );
}
console.log(`${NAMES.length} icons`);
