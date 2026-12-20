// Renders the iPhone startup images of the web app (apps/web/public/splash): the JoRapha mark and name on the light
// blue page colour, one portrait PNG per screen size listed in apps/web/src/lib/apple-startup-images.json.
// Run after changing the logo or the list: node scripts/ios-startup-images.mjs (uses sharp from Next.js).
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const fromWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
// sharp is an optional dependency of Next.js, so it is resolved from there.
const sharp = createRequire(fromWeb.resolve('next/package.json'))('sharp');

const devices = JSON.parse(
  readFileSync(new URL('../apps/web/src/lib/apple-startup-images.json', import.meta.url), 'utf8'),
);
const mark = readFileSync(new URL('../apps/web/public/icons/icon.svg', import.meta.url), 'utf8');
const outDir = new URL('../apps/web/public/splash/', import.meta.url);
mkdirSync(outDir, { recursive: true });

for (const { w, h, r } of devices) {
  const width = w * r;
  const height = h * r;
  const size = Math.round(96 * r);
  const logo = await sharp(Buffer.from(mark), { density: (72 * size) / 40 })
    .resize(size, size)
    .png()
    .toBuffer();
  // The name in the app's brand colour under the mark; system font, since the splash is drawn before any web font.
  const text = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <text x="50%" y="${Math.round(height * 0.44 + size * 0.5 + 44 * r)}" text-anchor="middle"
        font-family="Helvetica, Arial, sans-serif" font-size="${30 * r}" font-weight="700" fill="#082f49">JoRapha</text>
      <rect x="${Math.round(width / 2 - 18 * r)}" y="${Math.round(height * 0.44 + size * 0.5 + 60 * r)}"
        width="${36 * r}" height="${4 * r}" rx="${2 * r}" fill="#e2b443"/>
    </svg>`,
  );
  const name = `iphone-${width}x${height}.png`;
  await sharp({ create: { width, height, channels: 3, background: '#e0f2fe' } })
    .composite([
      {
        input: logo,
        left: Math.round((width - size) / 2),
        top: Math.round(height * 0.44 - size / 2),
      },
      { input: text, left: 0, top: 0 },
    ])
    .png({ palette: true, compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(name, outDir)));
  console.log(`apps/web/public/splash/${name}`);
}
