// Translator workflow for the UI strings (Step 5.5). packages/i18n/locales/*.json stay the single source; Tolgee or
// Weblate only receives and returns copies. Nothing is sent anywhere by this script.
//
//   pnpm i18n:check          same keys, no empty text, same {placeholders} in every locale (also run by the tests)
//   pnpm i18n:export <dir>   flat <locale>.json files ("key.path": "text"), which Tolgee and Weblate both read
//   pnpm i18n:import <dir>   checks the returned files, then writes them back; refuses everything on any problem
//
// Keys come from the code: import never adds, renames or removes one.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse, TYPE } from '@formatjs/icu-messageformat-parser';

export const LOCALES = ['fr', 'en'];
const SOURCE = 'fr';
const localesDir = fileURLToPath(new URL('../locales/', import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const isGroup = (v) => v !== null && typeof v === 'object';

export function flatten(obj, prefix = '') {
  return Object.fromEntries(
    Object.entries(obj).flatMap(([k, v]) =>
      isGroup(v) ? Object.entries(flatten(v, `${prefix}${k}.`)) : [[`${prefix}${k}`, v]],
    ),
  );
}

/** Flat values back into the nested shape and key order of the source. */
export function unflatten(shape, flat, prefix = '') {
  return Object.fromEntries(
    Object.entries(shape).map(([k, v]) => [
      k,
      isGroup(v) ? unflatten(v, flat, `${prefix}${k}.`) : flat[`${prefix}${k}`],
    ]),
  );
}

const PLURALS = /^(zero|one|two|few|many|other|=\d+)$/;

/**
 * The argument and tag names of an ICU message, with the options of a select ("sex:female|male|other"), also inside
 * plural and select branches. Throws when the message cannot be shown.
 */
export function placeholders(message) {
  // The phone apps write {{name}}, the web {name}: kept apart, because one does not work in the other.
  const text = message.replace(/\{\{\s*(\w+)\s*\}\}/g, '{phone_$1}');
  const names = new Set();
  const walk = (nodes) => {
    for (const n of nodes) {
      if (n.type === TYPE.literal || n.type === TYPE.pound) continue;
      const options = n.options ? Object.keys(n.options).sort() : [];
      if (n.type === TYPE.plural && options.some((o) => !PLURALS.test(o)))
        throw new Error(`unknown plural form in {${n.value}}`);
      names.add(n.type === TYPE.select ? `${n.value}:${options.join('|')}` : n.value);
      for (const o of Object.values(n.options ?? {})) walk(o.value);
      if (n.children) walk(n.children);
    }
  };
  // The parser stops at a stray "}" and returns what came before it, so ask for the position it reached.
  const nodes = parse(text, { captureLocation: true });
  if ((nodes.at(-1)?.location?.end.offset ?? 0) !== text.length) throw new Error('unexpected "}"');
  walk(nodes);
  return [...names].sort();
}

export function problems(source, flat, locale) {
  const found = Object.keys(source)
    .filter((k) => !Object.hasOwn(flat, k))
    .map((k) => `${locale}: missing ${k}`);
  for (const [key, value] of Object.entries(flat)) {
    if (!Object.hasOwn(source, key)) found.push(`${locale}: unknown key ${key}`);
    else if (typeof value !== 'string' || value.trim() === '')
      found.push(`${locale}: empty ${key}`);
    else {
      try {
        const want = placeholders(source[key]).join(', ');
        const got = placeholders(value).join(', ');
        if (want !== got) found.push(`${locale}: ${key} has {${got}}, expected {${want}}`);
      } catch (e) {
        found.push(`${locale}: ${key} is not a valid message (${e.message})`);
      }
    }
  }
  return found;
}

function stopOn(found) {
  if (found.length === 0) return;
  console.error(
    `${found.join('\n')}\n${found.length} translation problem(s); nothing was written.`,
  );
  process.exit(1);
}

function main([command, dir]) {
  const nested = Object.fromEntries(LOCALES.map((l) => [l, read(join(localesDir, `${l}.json`))]));
  const source = flatten(nested[SOURCE]);
  if (command === 'check') {
    stopOn(LOCALES.flatMap((l) => problems(source, flatten(nested[l]), l)));
    console.log(`${Object.keys(source).length} keys complete in ${LOCALES.join(', ')}.`);
  } else if (command === 'export' && dir) {
    mkdirSync(resolve(dir), { recursive: true });
    for (const l of LOCALES)
      writeFileSync(
        join(resolve(dir), `${l}.json`),
        `${JSON.stringify(flatten(nested[l]), null, 2)}\n`,
      );
    console.log(`Exported ${LOCALES.join(', ')} to ${resolve(dir)}.`);
  } else if (command === 'import' && dir) {
    const incoming = Object.fromEntries(
      LOCALES.map((l) => [l, read(join(resolve(dir), `${l}.json`))]),
    );
    stopOn(LOCALES.flatMap((l) => problems(source, incoming[l], l)));
    // French is edited here, never in the tool: a difference means it changed since the export.
    stopOn(
      Object.keys(source)
        .filter((k) => source[k] !== incoming[SOURCE][k])
        .map((k) => `${SOURCE}: ${k} changed since the export; export and translate again`),
    );
    for (const l of LOCALES.filter((x) => x !== SOURCE))
      writeFileSync(
        join(localesDir, `${l}.json`),
        `${JSON.stringify(unflatten(nested[SOURCE], incoming[l]), null, 2)}\n`,
      );
    console.log('Imported. Run pnpm format and pnpm test, then open a pull request.');
  } else {
    console.error('Usage: translations.mjs check | export <dir> | import <dir>');
    process.exit(2);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
