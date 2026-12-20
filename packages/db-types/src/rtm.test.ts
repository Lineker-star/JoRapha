import { describe, expect, it } from 'vitest';

// Repository checks live with the database tooling's tests (no other package runs scripts/*.mjs).
// @ts-expect-error -- plain ES module script without type declarations
import { checkRtm, HEADER, parseCsv } from '../../../scripts/rtm.mjs';

const check = checkRtm as (
  text: string,
  ids: Set<string>,
  exists: (p: string) => boolean,
) => string[];
const parse = parseCsv as (text: string) => string[][];
const head = (HEADER as string[]).join(',');
const ids = new Set(['OFF-004', 'BO-01']);
const exists = (p: string) => !p.includes('missing');

describe('requirements traceability check', () => {
  it('reads quoted fields with commas, quotes and line breaks', () => {
    expect(parse('a,"b, ""c""\nd",e\r\nf,g,h\n')).toEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['f', 'g', 'h'],
    ]);
  });

  it('accepts a complete matrix', () => {
    const csv = `${head}
BO-01,Access,-,BRS §4,,,not_software,Measured in the pilot
OFF-004,"Idempotent writes, client UUID",Phase 4,TA §7,packages/sync/src/protocol.ts,packages/sync/src/protocol.test.ts,implemented,
`;
    expect(check(csv, ids, exists)).toEqual([]);
  });

  it('refuses an implemented requirement without a test, a missing path, an unknown status or id', () => {
    const csv = `${head}
OFF-004,x,Phase 4,TA,a.ts,,implemented,
BO-01,x,-,BRS,missing.ts,,done,
RULE-99,x,-,-,,,partial,
`;
    expect(check(csv, ids, exists)).toEqual([
      'docs/rtm.csv row 2: OFF-004 is implemented but names no test',
      'docs/rtm.csv row 3: status "done" is not one of implemented, partial, owner_gate, not_started, not_software',
      'docs/rtm.csv row 3: BO-01 names missing.ts, which does not exist',
      'docs/rtm.csv row 4: RULE-99 is not a requirement of docs/specs',
    ]);
  });

  it('refuses a missing requirement, a duplicate and a wrong header', () => {
    expect(
      check(`${head}\nBO-01,x,-,-,,,not_software,\nBO-01,x,-,-,,,not_software,\n`, ids, exists),
    ).toEqual([
      'docs/rtm.csv row 3: BO-01 is listed twice',
      'docs/rtm.csv: OFF-004 (docs/specs) has no row',
    ]);
    expect(check('id,status\n', ids, exists)).toHaveLength(1);
  });
});
