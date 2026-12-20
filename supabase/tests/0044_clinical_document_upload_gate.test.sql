begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

-- The refusal of a real clinician's upload while the gate is closed is tested in 0018.
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and policyname = 'clinical_documents_insert' and with_check like '%consultation_uploads_open()%'),
  'the clinical-documents upload policy checks the scanner gate');
select ok(not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and policyname like 'clinical_documents%' and cmd in ('UPDATE', 'DELETE')),
  'clinical documents still have no update or delete policy (append-only)');

-- The gate defaults to closed (0020): the policy refuses every upload, whoever asks.
insert into provider.evidence_upload_gate (uploads_enabled) values (false)
on conflict (singleton) do update set uploads_enabled = false;
select is(private.consultation_uploads_open(), false, 'with the gate closed, the policy refuses every upload');

select * from finish();
rollback;
