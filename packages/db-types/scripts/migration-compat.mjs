// Rules of the migration compatibility check (check-migration-compat.mjs), separate so they can be tested.
//
// Phones run older app versions for days while offline (playbook 13.2), so a schema change must be backward
// compatible for one release: expand, migrate, then contract in a LATER release. A new migration that drops, renames
// or narrows what an older app or a queued offline write may still use fails the check, unless the statement is
// marked as the contract step of an earlier expand, with the pull request of that expand:
//   -- expand-contract: #140 column unused since then
// on the statement's own lines or on a comment line just before it. Every marked statement is listed in the CI log.
// Migrations up to BASELINE were merged before this check existed and are never edited, so they are not checked.
//
// This catches mistakes; it is not a security control. SQL built at run time (execute format(...)) is not seen, and
// every migration is still reviewed in the diff.

export const BASELINE = 55;
export const MARKER = /--\s*expand-contract:\s*#\d+/i;

/** The number of a migration file (0056_x.sql or a Supabase CLI timestamp 20261220101500_x.sql), or null. */
export function migrationNumber(fileName) {
  const match = /^(\d+)_.+\.sql$/.exec(fileName);
  return match ? Number(match[1]) : null;
}

/**
 * Splits SQL into statements: { text, start, end } with 0-based line numbers. Comments and the contents of quoted
 * strings are blanked in `text`. Dollar-quoted bodies are blanked too (a function body does not run during the
 * migration), except in a DO block, which does.
 */
export function statements(sql) {
  const out = [];
  let text = '';
  let line = 0;
  let start = null;
  let i = 0;
  const push = () => {
    if (text.trim() !== '') out.push({ text, start: start ?? line, end: line });
    text = '';
    start = null;
  };
  while (i < sql.length) {
    const c = sql[i];
    if (c === '\n') {
      line += 1;
      text += ' ';
      i += 1;
      continue;
    }
    if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && sql[i + 1] === '*') {
      const close = sql.indexOf('*/', i + 2);
      const stop = close === -1 ? sql.length : close + 2;
      line += (sql.slice(i, stop).match(/\n/g) ?? []).length;
      i = stop;
      text += ' ';
      continue;
    }
    if (start === null && !/\s/.test(c)) start = line;
    if (c === "'") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      line += (sql.slice(i, j + 1).match(/\n/g) ?? []).length;
      text += "''";
      i = j + 1;
      continue;
    }
    const tag = c === '$' ? /^\$[A-Za-z_]*\$/.exec(sql.slice(i))?.[0] : undefined;
    if (tag) {
      const close = sql.indexOf(tag, i + tag.length);
      const stop = close === -1 ? sql.length : close + tag.length;
      const body = sql.slice(i + tag.length, close === -1 ? sql.length : close);
      const isDo = /^\s*do\b/i.test(text);
      text += isDo ? ` ${body.replace(/\n/g, ' ')} ` : ' $body$ ';
      line += (sql.slice(i, stop).match(/\n/g) ?? []).length;
      i = stop;
      continue;
    }
    if (c === ';') {
      text += ';';
      push();
      i += 1;
      continue;
    }
    text += c;
    i += 1;
  }
  push();
  return out;
}

const ALTER_TABLE = /^\s*alter\s+table\b/i;
const IDENT = String.raw`(?:"[^"]+"|\w+)`;

/** Reasons a statement may break an older client (before markers and exemptions). A DO block: those of its parts. */
function reasonsOf(text) {
  if (!/^\s*do\b/i.test(text)) return reasonsOfOne(text);
  return text
    .replace(/^\s*do\b/i, '')
    .split(';')
    .flatMap((part) =>
      reasonsOfOne(part.replace(/^\s*(?:(?:begin|end|loop|then|else)\b\s*)+/i, '')),
    );
}

function reasonsOfOne(text) {
  const reasons = [];
  const s = text.replace(/\s+/g, ' ');
  if (ALTER_TABLE.test(s)) {
    if (
      new RegExp(
        String.raw`\bdrop\s+(?!constraint\b|default\b|not\s+null\b|identity\b|expression\b)`,
        'i',
      ).test(s)
    )
      reasons.push('drops a column');
    if (
      new RegExp(
        String.raw`\brename\s+(?:column\s+)?(?!to\b|constraint\b)${IDENT}\s+to\b`,
        'i',
      ).test(s)
    )
      reasons.push('renames a column');
    if (/\brename\s+to\b/i.test(s)) reasons.push('renames a table');
    if (/\bset\s+schema\b/i.test(s)) reasons.push('moves a table to another schema');
    if (
      new RegExp(String.raw`\balter\s+(?:column\s+)?${IDENT}\s+(?:set\s+data\s+)?type\b`, 'i').test(
        s,
      )
    )
      reasons.push('changes a column type');
    if (new RegExp(String.raw`\balter\s+(?:column\s+)?${IDENT}\s+set\s+not\s+null\b`, 'i').test(s))
      reasons.push('makes a column required');
    if (
      /\badd\s+(?:constraint\s+\S+\s+)?(?:check|unique|primary\s+key|foreign\s+key|exclude)\b/i.test(
        s,
      )
    )
      reasons.push('adds a constraint older clients may not meet');
    const addColumn = new RegExp(
      String.raw`(?:^\s*alter\s+table\s+(?:only\s+)?\S+\s+|^\s*)add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(?!constraint\b|check\b|unique\b|primary\b|foreign\b|exclude\b)${IDENT}\s+[a-z]`,
      'i',
    );
    for (const clause of s.split(',')) {
      if (addColumn.test(clause) && /\bnot\s+null\b/i.test(clause) && !/\bdefault\b/i.test(clause))
        reasons.push('adds a required column without a default');
    }
  }
  if (/^\s*drop\s+(?:table|view|materialized\s+view|type|domain|schema)\b/i.test(s))
    reasons.push('drops a table, view, type or schema');
  if (/^\s*alter\s+(?:view|materialized\s+view)\b.*\b(?:rename|set\s+schema)\b/i.test(s))
    reasons.push('renames or moves a view');
  if (/^\s*drop\s+(?:function|procedure|routine)\b.*\bapi\./i.test(s))
    reasons.push('drops an API function');
  if (
    /^\s*alter\s+(?:function|procedure|routine)\s+api\..*\b(?:rename\s+to|set\s+schema)\b/i.test(s)
  )
    reasons.push('renames or moves an API function');
  if (
    /^\s*revoke\b.*\bon\s+(?:function|all\s+functions\s+in\s+schema|schema)\s+api\b.*\bfrom\b.*\bauthenticated\b/i.test(
      s,
    )
  )
    reasons.push('takes an API function away from signed-in users');
  return reasons;
}

/** Postgres spellings of the same type, so a signature compares equal however it was written. */
const SYNONYMS = [
  [/\btimestamp with time zone\b/g, 'timestamptz'],
  [/\btimestamp without time zone\b/g, 'timestamp'],
  [/\bcharacter varying\b/g, 'varchar'],
  [/\b(?:int|int4)\b/g, 'integer'],
  [/\bint8\b/g, 'bigint'],
  [/\bbool\b/g, 'boolean'],
  [/\bdouble precision\b/g, 'float8'],
];
const TYPE_START = /^(?:double|character|timestamp|time|bit|interval|national)$/;

/** The input types of a parameter list, normalised: "(p_from date default null, out x int)" -> "date". */
export function signature(params) {
  const parts = [];
  let depth = 0;
  let part = '';
  for (const c of params) {
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (c === ',' && depth === 0) {
      parts.push(part);
      part = '';
    } else part += c;
  }
  parts.push(part);
  return parts
    .map((p) => p.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter(Boolean)
    .map((p) => p.replace(/\s*(?:\bdefault\b|=).*$/, ''))
    .filter((p) => !/^(?:out)\s/.test(p))
    .map((p) => p.replace(/^(?:in|inout|variadic)\s+/, ''))
    .map((p) => {
      const words = p.split(' ');
      // "p_from date": the first word is a parameter name when it is a plain identifier followed by a type.
      const named =
        words.length > 1 &&
        /^[a-z_][a-z0-9_]*$/.test(words[0] ?? '') &&
        /^[a-z_]/.test(words[1] ?? '') &&
        !TYPE_START.test(words[0] ?? '');
      return named ? words.slice(1).join(' ') : p;
    })
    .map((p) =>
      SYNONYMS.reduce((t, [from, to]) => t.replace(from, to), p).replace(
        /^public\.|^extensions\./,
        '',
      ),
    )
    .join(',');
}

/** The api functions a DROP FUNCTION statement names: [{ name, args }]. */
function droppedFunctions(text) {
  const found = [];
  const pattern = /\bapi\.(\w+)\s*\(([^)]*)\)/gi;
  let match;
  while ((match = pattern.exec(text)))
    found.push({ name: match[1].toLowerCase(), args: signature(match[2]) });
  // A drop without an argument list cannot be matched to a create: it always needs the marker.
  if (found.length === 0 && /\bapi\./i.test(text)) found.push({ name: null, args: null });
  return found;
}

/** Each dropped function is created again later in the same migration, under the same name and input types. */
function recreated(statementIndex, all) {
  const dropped = droppedFunctions(all[statementIndex].text);
  return dropped.every(({ name, args }) => {
    if (name === null) return false;
    const create = new RegExp(
      String.raw`^\s*create\s+(?:or\s+replace\s+)?function\s+api\.${name}\s*\(`,
      'i',
    );
    return all.slice(statementIndex + 1).some((st) => {
      if (!create.test(st.text)) return false;
      const open = st.text.indexOf('(');
      let depth = 0;
      for (let k = open; k < st.text.length; k += 1) {
        if (st.text[k] === '(') depth += 1;
        if (st.text[k] === ')') depth -= 1;
        if (depth === 0) return signature(st.text.slice(open + 1, k)) === args;
      }
      return false;
    });
  });
}

/**
 * Problems in one migration: { line, reason } (1-based) for each statement that may break an older client and is not
 * marked; and `marked`: { line, marker } for each marked one, to be listed in the CI log.
 * `earlierApiFunctions`: names of the api functions defined by earlier migrations (older clients may call them).
 */
export function inspect(sql, earlierApiFunctions = new Set()) {
  const lines = sql.split('\n');
  const all = statements(sql);
  const problems = [];
  const marked = [];
  // What this migration itself created or dropped before a statement: no older client can depend on it yet.
  const createdTables = new Set();
  const createdFunctions = new Set();
  const droppedConstraints = new Set();
  all.forEach((st, index) => {
    const s = st.text.replace(/\s+/g, ' ');
    let reasons = reasonsOf(st.text);
    if (reasons.includes('drops an API function') && recreated(index, all))
      reasons = reasons.filter((r) => r !== 'drops an API function');
    const table = /^\s*alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(\S+)/i
      .exec(s)?.[1]
      ?.toLowerCase();
    if (table && createdTables.has(table))
      reasons = reasons.filter(
        (r) =>
          r !== 'adds a constraint older clients may not meet' &&
          r !== 'adds a required column without a default',
      );
    // The same constraint dropped and added again (usually a longer list of allowed values): left to review.
    const added = /\badd\s+constraint\s+(\S+)/i.exec(s)?.[1]?.toLowerCase();
    if (added && droppedConstraints.has(`${table}:${added}`))
      reasons = reasons.filter((r) => r !== 'adds a constraint older clients may not meet');
    const revoked = /\bon\s+function\s+api\.(\w+)/i.exec(s)?.[1]?.toLowerCase();
    if (revoked && createdFunctions.has(revoked))
      reasons = reasons.filter((r) => r !== 'takes an API function away from signed-in users');

    const newTable =
      /^\s*create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(\S+?)\s*\(/i.exec(s)?.[1];
    if (newTable) createdTables.add(newTable.toLowerCase());
    const newFunction = /^\s*create\s+(?:or\s+replace\s+)?function\s+api\.(\w+)/i.exec(s)?.[1];
    // New only if no earlier migration defined it: revoking a function older clients call is never exempt.
    if (newFunction && !earlierApiFunctions.has(newFunction.toLowerCase()))
      createdFunctions.add(newFunction.toLowerCase());
    for (const m of s.matchAll(/\bdrop\s+constraint\s+(?:if\s+exists\s+)?(\S+)/gi))
      if (table) droppedConstraints.add(`${table}:${m[1].replace(/[;,]$/, '').toLowerCase()}`);
    if (reasons.length === 0) return;
    const own = lines.slice(st.start, st.end + 1).find((l) => MARKER.test(l));
    const before = lines[st.start - 1] ?? '';
    const marker = own ?? (/^\s*--/.test(before) && MARKER.test(before) ? before : undefined);
    if (marker) marked.push({ line: st.start + 1, marker: marker.trim() });
    else for (const reason of reasons) problems.push({ line: st.start + 1, reason });
  });
  return { problems, marked };
}

/** The problems only (see inspect). */
export const findProblems = (sql, earlierApiFunctions) =>
  inspect(sql, earlierApiFunctions).problems;

/** The api functions a migration defines (to build earlierApiFunctions for the next ones). */
export function apiFunctionsDefined(sql) {
  const names = new Set();
  for (const st of statements(sql)) {
    const name = /^\s*create\s+(?:or\s+replace\s+)?function\s+api\.(\w+)/i.exec(st.text)?.[1];
    if (name) names.add(name.toLowerCase());
  }
  return names;
}
