// Rules of the requirements traceability check (check-rtm.mjs, playbook 14.2), separate so they can be tested.
// docs/rtm.csv has one row per requirement of docs/specs. A requirement marked implemented must name at least one
// test, every path it names must exist, and every requirement id of the specs must have a row.

export const HEADER = [
  'requirement_id',
  'requirement',
  'release',
  'design_reference',
  'implementing_files',
  'tests',
  'status',
  'notes',
];
export const STATUSES = ['implemented', 'partial', 'owner_gate', 'not_started', 'not_software'];
export const ID_PATTERN = /\b(?:PRD-ID-\d{3}|OFF-\d{3}|BR-\d{3}|RULE-\d{2}|BO-\d{2})\b/g;

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const paths = (cell) =>
  cell
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);

/**
 * Problems in the matrix, as sentences. `specIds`: the ids found in the specs; `exists(path)`: whether a repository
 * path exists.
 */
export function checkRtm(text, specIds, exists) {
  const rows = parseCsv(text);
  const problems = [];
  const header = rows.shift() ?? [];
  if (header.join(',') !== HEADER.join(',')) {
    return [`docs/rtm.csv: the header must be ${HEADER.join(',')}`];
  }
  const seen = new Set();
  rows.forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== HEADER.length) {
      problems.push(`docs/rtm.csv row ${line}: ${cells.length} fields instead of ${HEADER.length}`);
      return;
    }
    const [id, , , , files, tests, status] = cells;
    if (seen.has(id)) problems.push(`docs/rtm.csv row ${line}: ${id} is listed twice`);
    seen.add(id);
    if (!specIds.has(id))
      problems.push(`docs/rtm.csv row ${line}: ${id} is not a requirement of docs/specs`);
    if (!STATUSES.includes(status)) {
      problems.push(
        `docs/rtm.csv row ${line}: status "${status}" is not one of ${STATUSES.join(', ')}`,
      );
    }
    if (status === 'implemented' && paths(tests).length === 0) {
      problems.push(`docs/rtm.csv row ${line}: ${id} is implemented but names no test`);
    }
    for (const path of [...paths(files), ...paths(tests)]) {
      if (!exists(path))
        problems.push(`docs/rtm.csv row ${line}: ${id} names ${path}, which does not exist`);
    }
  });
  for (const id of [...specIds].sort()) {
    if (!seen.has(id)) problems.push(`docs/rtm.csv: ${id} (docs/specs) has no row`);
  }
  return problems;
}
