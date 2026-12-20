import { describe, expect, it } from 'vitest';

import {
  applyMigration,
  compatibleParameters,
  findProblems,
  inspect,
  migrationNumber,
  parameters,
  signature,
  // @ts-expect-error -- plain ES module script without type declarations
} from '../scripts/migration-compat.mjs';

type Problem = { line: number; reason: string };
const problems = findProblems as (sql: string) => Problem[];
const reasons = (sql: string) => problems(sql).map((p) => p.reason);
type Earlier = Map<string, unknown[]>;
const defined = (sql: string): Earlier => {
  const earlier: Earlier = new Map();
  (applyMigration as (e: Earlier, s: string) => void)(earlier, sql);
  return earlier;
};
const inspectWith = inspect as (
  sql: string,
  earlier?: Earlier,
) => { problems: Problem[]; marked: unknown[]; notices: unknown[] };
const findWith = (sql: string, earlier: Earlier) => inspectWith(sql, earlier).problems;

describe('migration compatibility check', () => {
  it('reads numbered and timestamped migration names', () => {
    expect(migrationNumber('0056_lab_fix.sql')).toBe(56);
    expect(migrationNumber('20261220101500_lab_fix.sql')).toBe(20261220101500);
    expect(migrationNumber('0056_name.v2.sql')).toBe(56);
    expect(migrationNumber('README.md')).toBeNull();
  });

  it('accepts additive changes', () => {
    expect(
      problems(`create table x.t (id uuid primary key, n int not null, check (n > 0));
alter table x.t add column note text;
alter table x.t add column flag boolean not null default false;
alter table x.t alter column n drop not null;
alter table x.t alter column n set default 1;
alter table x.t drop constraint t_n_check;
alter table x.t rename constraint a to b;
revoke execute on function api.f(uuid) from public, anon;
create or replace function api.f() returns int language sql as $$ select 1 $$;`),
    ).toEqual([]);
  });

  it('finds drops, renames and narrowing changes, with or without the word COLUMN', () => {
    expect(
      reasons(`alter table x.t
  drop column note;
alter table x.t drop note;
alter table x.t rename column a to b;
alter table x.t rename a to b;
alter table x.t rename to u;
drop table x.old;
alter table x.t alter column n type bigint;
alter table x.t alter n set data type bigint;
alter table x.t alter n set not null;
alter table x.t add constraint pos check (n > 0);
alter table x.t add column m int not null;
drop type x.kind;
drop view x.v;
revoke execute on function api.f(uuid) from authenticated;
alter function api.f(uuid) rename to g;`),
    ).toEqual([
      'drops a column',
      'drops a column',
      'renames a column',
      'renames a column',
      'renames a table',
      'drops a table, view, type or schema',
      'changes a column type',
      'changes a column type',
      'makes a column required',
      'adds a constraint older clients may not meet',
      'adds a required column without a default',
      'drops a table, view, type or schema',
      'drops a table, view, type or schema',
      'takes an API function away from signed-in users',
      'renames or moves an API function',
    ]);
    expect(problems('alter table x.t\n  drop column note;')[0]?.line).toBe(1);
  });

  it('accepts a marked contract step that names its expand PR', () => {
    expect(
      problems(`-- expand-contract: #140 column unused since then
alter table x.t drop column note;
alter table x.t drop column old; -- expand-contract: #141 replaced by new_col`),
    ).toEqual([]);
    const { marked } = inspectWith(
      '-- expand-contract: #140 unused\nalter table x.t drop column note;',
    );
    expect(marked).toEqual([{ line: 2, marker: '-- expand-contract: #140 unused' }]);
  });

  it('refuses an empty marker, one without a PR, and one that belongs to the previous statement', () => {
    expect(problems(`-- expand-contract:\nalter table x.t drop column note;`)).toHaveLength(1);
    expect(problems(`-- expand-contract: unused\nalter table x.t drop column note;`)).toHaveLength(
      1,
    );
    expect(
      problems(`alter table x.t drop column a; -- expand-contract: #140 unused
alter table x.t drop column b;`).map((p) => p.line),
    ).toEqual([2]);
  });

  it('ignores comments, string contents and function bodies, but not DO blocks', () => {
    expect(problems(`-- alter table x.t drop column note;\n/* drop table x.t; */`)).toEqual([]);
    expect(problems(`select 'alter table x.t drop column a;';`)).toEqual([]);
    expect(
      problems(`create function private.f() returns void language plpgsql as $$
begin
  drop table if exists tmp_x;
end $$;`),
    ).toEqual([]);
    expect(reasons(`do $$ begin alter table x.t drop column a; end $$;`)).toEqual([
      'drops a column',
    ]);
  });

  it('accepts an API function dropped and created again so that older callers still work', () => {
    const earlier = defined(
      `create function api.my_visits(p_from date default null, p_days integer default 14) returns int language sql as $$ select 1 $$;`,
    );
    const { problems: found, notices } = inspectWith(
      `drop function if exists api.my_visits(date, integer);
create function api.my_visits(p_from date default null, p_days int default 14, p_all boolean default false)
returns table (a int) language sql as $$ select 1 $$;`,
      earlier,
    );
    expect(found).toEqual([]);
    expect(notices).toHaveLength(1);
  });

  it('refuses a re-created API function older callers cannot reach', () => {
    const earlier =
      defined(`create function api.foo(p_id uuid, p_note text default null) returns int
language sql as $$ select 1 $$;
create function api.a(p uuid) returns int language sql as $$ select 1 $$;
create function api.b(p uuid) returns int language sql as $$ select 1 $$;`);
    const drop = 'drop function api.foo(uuid, text);\n';
    const body = ' returns int language sql as $$ select 1 $$;';
    // A renamed parameter, a removed default, a new required parameter, another type.
    for (const params of [
      'p_patient uuid, p_note text default null',
      'p_id uuid, p_note text',
      'p_id uuid, p_note text default null, p_more int',
      'p_id text, p_note text default null',
    ])
      expect(findWith(`${drop}create function api.foo(${params})${body}`, earlier)).toHaveLength(1);
    // Only one of the dropped functions is created again; the create is only in a string, or comes first.
    expect(
      findWith(
        `drop function api.a(uuid), api.b(uuid);\ncreate function api.a(p uuid)${body}`,
        earlier,
      ),
    ).toHaveLength(1);
    expect(
      findWith(
        `${drop}select 'create function api.foo(p_id uuid, p_note text default null)';`,
        earlier,
      ),
    ).toHaveLength(1);
    expect(
      findWith(
        `create function api.foo(p_id uuid, p_note text default null)${body}\n${drop}`,
        earlier,
      ),
    ).toHaveLength(1);
    // Not defined by an earlier migration: nothing to compare with, the marker is needed.
    expect(
      findWith(
        `drop function api.new_one(uuid);\ncreate function api.new_one(p uuid)${body}`,
        new Map(),
      ),
    ).toHaveLength(1);
  });

  it('refuses a new overload of an existing API function, created without a drop', () => {
    const earlier = defined(
      'create function api.foo(p_id uuid) returns int language sql as $$ select 1 $$;',
    );
    const body = ' returns int language sql as $$ select 1 $$;';
    expect(
      findWith(
        `create or replace function api.foo(p_id uuid, p_x text default null)${body}`,
        earlier,
      ).map((p) => p.reason),
    ).toEqual(['adds an overload of an API function (older calls become ambiguous)']);
    // Replacing the same version, or a brand-new function, is fine.
    expect(findWith(`create or replace function api.foo(p_id uuid)${body}`, earlier)).toEqual([]);
    expect(findWith(`create function api.bar(p_id uuid)${body}`, earlier)).toEqual([]);
    // An overload an earlier migration already dropped does not count.
    const replaced = defined(`create function api.foo(p_id uuid)${body}
drop function api.foo(uuid);
create function api.foo(p_id uuid, p_x text default null)${body}`);
    expect(
      findWith(
        `create or replace function api.foo(p_id uuid, p_x text default null)${body}`,
        replaced,
      ),
    ).toEqual([]);
  });

  it('compares parameters by name, type and default', () => {
    const params = parameters as (
      s: string,
    ) => { name: string | null; type: string; hasDefault: boolean }[];
    const compatible = compatibleParameters as (a: unknown[], b: unknown[]) => boolean;
    expect(params('p_at timestamp with time zone default now(), out total int, p_n int4')).toEqual([
      { name: 'p_at', type: 'timestamptz', hasDefault: true },
      { name: 'p_n', type: 'integer', hasDefault: false },
    ]);
    expect(compatible(params('p_a uuid'), params('p_a uuid, p_b int default 1'))).toBe(true);
    expect(compatible(params('p_a uuid'), params('p_x uuid'))).toBe(false);
  });

  it('normalises signatures', () => {
    const sig = signature as (s: string) => string;
    expect(sig('p_at timestamp with time zone default now(), out total int, p_n int4')).toBe(
      'timestamptz,integer',
    );
    expect(sig('double precision, numeric(10, 2)')).toBe('float8,numeric(10, 2)');
  });

  it('allows what this migration creates itself: constraints on a new table, revokes on a new function', () => {
    const find = findProblems as (sql: string, earlier?: Earlier) => Problem[];
    expect(
      find(`create table x.n (id uuid, k text);
alter table x.n add constraint k_known check (k in ('a', 'b'));
alter table x.n add column m int not null;
create or replace function api.job() returns int language sql as $$ select 1 $$;
revoke execute on function api.job() from public, anon, authenticated;`),
    ).toEqual([]);
    // The same function defined by an earlier migration: older clients may call it.
    expect(
      find(
        `create or replace function api.job() returns int language sql as $$ select 1 $$;
revoke execute on function api.job() from authenticated;`,
        defined('create function api.job() returns int language sql as $ select 1 $;'),
      ),
    ).toHaveLength(1);
  });

  it('allows a constraint replaced under the same name, but not a new one on an existing table', () => {
    expect(
      problems(`alter table x.o drop constraint o_code_check;
alter table x.o add constraint o_code_check check (code in ('a', 'b', 'c'));`),
    ).toEqual([]);
    expect(
      inspectWith(`alter table x.o drop constraint o_code_check;
alter table x.o add constraint o_code_check check (code in ('a'));`).notices,
    ).toHaveLength(1);
    expect(problems(`alter table x.o add constraint o_new check (n > 0);`)).toHaveLength(1);
    // A CHECK mentioning "not null" is not a new required column.
    expect(
      reasons(
        `alter table x.o add constraint o_end check (status <> 'ended' or ended_by is not null);`,
      ),
    ).toEqual(['adds a constraint older clients may not meet']);
  });

  it('does not flag dropping a private function or a policy', () => {
    expect(
      problems(`drop function if exists private.helper(uuid);
drop policy if exists p on x.t;`),
    ).toEqual([]);
  });
});
