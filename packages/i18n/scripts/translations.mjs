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

/** ICU argument names, also inside plural and select branches: "{n, plural, one {# of {total}}}" → n, total. */
export function placeholders(text) {
  const names = new Set();
  let i = 0;
  // A message runs to the "}" that closes its branch (or to the end of the text).
  function message() {
    while (i < text.length && text[i] !== '}') {
      if (text[i] === '{') argument();
      else i += 1;
    }
  }
  function argument() {
    const head = /^\{\s*([\w]+)\s*(?:,\s*(plural|select|selectordinal)\s*,)?/.exec(text.slice(i));
    if (!head) {
      i += 1;
      return;
    }
    names.add(head[1]);
    i += head[0].length;
    while (i < text.length && text[i] !== '}') {
      const branch = head[2] && text[i] === '{';
      i += 1;
      if (branch) {
        message();
        i += 1; // the branch's "}"
      }
    }
    i += 1; // the argument's "}"
  }
  message();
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
      const want = placeholders(source[key]).join(', ');
      const got = placeholders(value).join(', ');
      if (want !== got) found.push(`${locale}: ${key} has {${got}}, expected {${want}}`);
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
    for (const l of LOCALES)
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
