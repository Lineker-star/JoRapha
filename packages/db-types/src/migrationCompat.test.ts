import { describe, expect, it } from 'vitest';

// @ts-expect-error -- plain ES module script without type declarations
import { findProblems, migrationNumber } from '../scripts/migration-compat.mjs';

type Problem = { line: number; reason: string };
const problems = findProblems as (sql: string) => Problem[];

describe('migration compatibility check', () => {
  it('reads the migration number', () => {
    expect(migrationNumber('0056_lab_fix.sql')).toBe(56);
    expect(migrationNumber('README.md')).toBeNull();
  });

  it('accepts additive changes', () => {
    expect(
      problems(`create table x.t (id uuid primary key);
alter table x.t add column note text;
create or replace function api.f() returns int language sql as $$ select 1 $$;`),
    ).toEqual([]);
  });

  it('finds drops, renames and narrowing changes, at their first line', () => {
    const found = problems(`alter table x.t
  drop column note;
alter table x.t rename column a to b;
alter table x.t rename to u;
drop table x.old;
alter table x.t alter column n type bigint;
alter table x.t alter column n set not null;
drop function if exists api.old_call(uuid);
drop type x.kind;`);
    expect(found.map((p) => p.reason)).toEqual([
      'drops a column',
      'renames a column',
      'renames a table',
      'drops a table',
      'changes a column type',
      'makes a column required',
      'drops an API function',
      'drops a type',
    ]);
    expect(found[0]?.line).toBe(1);
  });

  it('accepts a marked contract step, on the line before or the same line', () => {
    expect(
      problems(`-- expand-contract: column unused since release 0.4 (#140)
alter table x.t drop column note;
alter table x.t drop column old; -- expand-contract: replaced by new_col two releases ago`),
    ).toEqual([]);
  });

  it('ignores commented-out statements and an empty marker', () => {
    expect(problems(`-- alter table x.t drop column note;\n/* drop table x.t; */`)).toEqual([]);
    expect(problems(`-- expand-contract:\nalter table x.t drop column note;`)).toHaveLength(1);
  });

  it('accepts an API function dropped and created again under the same name', () => {
    expect(
      problems(`drop function if exists api.my_visits(date);
create function api.my_visits(p_from date) returns int language sql as $$ select 1 $$;`),
    ).toEqual([]);
    expect(
      problems(`drop function if exists api.my_visits(date);
create function api.my_visits_v2(p_from date) returns int language sql as $$ select 1 $$;`),
    ).toHaveLength(1);
  });

  it('does not flag dropping a private function or a policy', () => {
    expect(
      problems(`drop function if exists private.helper(uuid);
drop policy if exists p on x.t;`),
    ).toEqual([]);
  });
});
