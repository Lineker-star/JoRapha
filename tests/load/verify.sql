-- After the load test (tests/load/README.md): every household sent exists exactly once, and every operation is
-- logged exactly once, however many times its batch was delivered. Fails (division by zero) on a mismatch.
\set ON_ERROR_STOP on

select
  (select count(*) from community.household h
     where h.catchment_id in (select md5('load-catchment-' || i)::uuid
                              from generate_series(1, current_setting('load.accounts')::int) as i)) as households,
  (select count(*) from sync.operation o
     where o.device_id in (select md5('load-device-' || i)::uuid
                           from generate_series(1, current_setting('load.phones')::int) as i)) as operations,
  current_setting('load.expected')::int as expected
\gset

\echo households :households, operations :operations, expected :expected
select 1 / ((:households = :expected and :operations = :expected)::int) as ok;
