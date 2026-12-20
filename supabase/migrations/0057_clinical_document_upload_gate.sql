-- Threat model top risk 2 (docs/security/threat-model.md): clinical-document uploads go through the same malware-scanner
-- gate as credential documents, lab PDFs and consultation attachments (provider.evidence_upload_gate, closed until the
-- scanner is approved). Before this, a clinician with a consented care relationship could upload an unscanned file into
-- a patient's chart. No app uses this bucket yet; reads, the existing files and the recording RPC are unchanged.

do $do$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: clinical-documents policy not changed';
    return;
  end if;
  execute 'drop policy if exists clinical_documents_insert on storage.objects';
  execute $p$
    create policy clinical_documents_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'clinical-documents'
      and private.consultation_uploads_open()
      and private.can_upload_clinical_document(private.clinical_document_patient(name))
    )$p$;
end;
$do$;
