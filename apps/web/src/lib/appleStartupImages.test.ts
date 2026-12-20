import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { appleStartupImages } from './appleStartupImages';

const publicDir = fileURLToPath(new URL('../../public', import.meta.url));

/** Width and height from a PNG header (IHDR follows the 8-byte signature and the chunk length and type). */
function pngSize(path: string): [number, number] {
  const head = readFileSync(path);
  return [head.readUInt32BE(16), head.readUInt32BE(20)];
}

describe('appleStartupImages', () => {
  const images = appleStartupImages();

  it('lists each screen once', () => {
    expect(new Set(images.map((i) => i.media)).size).toBe(images.length);
  });

  it('points at a generated PNG of the exact pixel size of each screen', () => {
    for (const { url } of images) {
      const file = `${publicDir}${url}`;
      expect(existsSync(file), `${url} missing: run node scripts/ios-startup-images.mjs`).toBe(
        true,
      );
      const [, w, h] = /(\d+)x(\d+)\.png$/.exec(url) ?? [];
      expect(pngSize(file)).toEqual([Number(w), Number(h)]);
    }
  });
});
