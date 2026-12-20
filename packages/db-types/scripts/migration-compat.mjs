// Rules of the migration compatibility check (check-migration-compat.mjs), separate so they can be tested.
//
// Phones run older app versions for days while offline (playbook 13.2), so a schema change must be backward
// compatible for one release: expand, migrate, then contract in a LATER release. A new migration that drops or renames
// what an older app or a queued offline write may still use fails the check, unless the statement is marked as the
// contract step of an earlier expand with a comment on the same line or the line before:
//   -- expand-contract: <why it is safe now, e.g. "column unused since release 0.4 (#140)">
// Migrations up to BASELINE were merged before this check existed and are never edited, so they are not checked.

export const BASELINE = 55;
export const MARKER = /--\s*expand-contract:\s*\S/i;

/** What may break an older client, with the reason shown when it is found. */
const RULES = [
  { pattern: /\bdrop\s+column\b/i, reason: 'drops a column' },
  { pattern: /\brename\s+column\b/i, reason: 'renames a column' },
  { pattern: /\balter\s+table\b[^;]*\brename\s+to\b/i, reason: 'renames a table' },
  { pattern: /\bdrop\s+table\b/i, reason: 'drops a table' },
  { pattern: /\balter\s+column\b[^;]*\btype\b/i, reason: 'changes a column type' },
  { pattern: /\balter\s+column\b[^;]*\bset\s+not\s+null\b/i, reason: 'makes a column required' },
  {
    pattern: /\bdrop\s+function\b[^;]*\bapi\./i,
    reason: 'drops an API function',
    // Dropped and created again under the same name (e.g. to return one more column): callers still find it.
    allowed: (statement, code) => {
      const name = /\bapi\.(\w+)/i.exec(statement)?.[1];
      if (!name) return false;
      return new RegExp(
        `\\bcreate\\s+(or\\s+replace\\s+)?function\\s+api\\.${name}\\s*\\(`,
        'i',
      ).test(code);
    },
  },
  {
    pattern: /\balter\s+function\b[^;]*\bapi\.[^;]*\brename\s+to\b/i,
    reason: 'renames an API function',
  },
  { pattern: /\bdrop\s+type\b/i, reason: 'drops a type' },
];

/** The migration number of a file name like 0056_name.sql, or null. */
export function migrationNumber(fileName) {
  const match = /^(\d{4})_[\w-]+\.sql$/.exec(fileName);
  return match ? Number(match[1]) : null;
}

/** Text without SQL comments, so a commented-out statement never counts (line numbers are kept). */
function withoutComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, '');
}

/**
 * Problems in one migration: { line, reason } for each statement that may break an older client and is not marked.
 * Statements spanning lines are matched on the joined text and reported at their first line.
 */
export function findProblems(sql) {
  const lines = sql.split('\n');
  const all = withoutComments(sql);
  const code = all.split('\n');
  const problems = [];
  let start = 0;
  let statement = '';
  for (let i = 0; i < code.length; i += 1) {
    if (statement.trim() === '') start = i;
    statement += `${code[i]} `;
    if (!code[i].includes(';') && i < code.length - 1) continue;
    for (const rule of RULES) {
      if (!rule.pattern.test(statement)) continue;
      if (rule.allowed?.(statement, all)) continue;
      const marked = [start - 1, start, i].some((n) => n >= 0 && MARKER.test(lines[n] ?? ''));
      if (!marked) problems.push({ line: start + 1, reason: rule.reason });
    }
    statement = '';
  }
  return problems;
}
