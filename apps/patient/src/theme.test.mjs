import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const config = require(join(root, 'tailwind.config.js'));
const colors = config.theme.extend.colors;

/** @param {string} dir @returns {string[]} */
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });
}

describe('theme colours', () => {
  // NativeWind silently drops a class whose shade is not in the theme: a button would lose its background.
  it('defines every brand, gold and ink shade the screens use', () => {
    const missing = new Set();
    for (const file of [...sources(join(root, 'src')), ...sources(join(root, 'app'))]) {
      const text = readFileSync(file, 'utf8');
      for (const [, family, shade] of text.matchAll(
        /\b(?:bg|text|border|ring|from|to|divide|placeholder)-(brand|gold|ink)-(\d+)\b/g,
      )) {
        if (!colors[family]?.[shade]) missing.add(`${family}-${shade}`);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });
});
