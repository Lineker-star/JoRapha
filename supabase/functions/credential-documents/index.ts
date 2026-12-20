// credential-documents — the only way credential documents are sealed and opened (migration 0019).
//
//   { action: 'seal', path }          applicant: check, scan and copy an upload to the locked bucket
//   { action: 'open', credentialId }  reviewer: audited access, returns a link to the sealed copy (5 minutes)
//
// 1. The caller's JWT is verified, and the database authorizes AS THE CALLER (role, MFA, ownership) before the
//    service_role client touches anything. The service_role key exists only in this function's secrets.
// 2. The client never chooses the bucket, the link's lifetime or, when opening, the path.
// 3. Every file is scanned by the self-hosted scanner (infra/scanner; secrets SCANNER_URL and SCANNER_TOKEN) before
//    it is sealed. Without it, sealing is refused (SCANNER_NOT_CONFIGURED), except on a local stack that sets
//    ALLOW_UNSCANNED_DOCUMENTS=true for synthetic files. Any unclear answer is refused too. The database gate
//    (provider.evidence_upload_gate) must also be open.
// 4. Answers: 200 { ok: true } or { signedPath } · 4xx/503 { error: CODE }.
//
// Never logs paths, names or file content; only reason codes.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
import { z } from 'npm:zod@4.6.7';

import { detectType, isEvidencePath, isNotFound, maySkipScan } from './checks.ts';
import { scanBytes, scannerConfig } from './scan.ts';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';

const UPLOADS = 'credential-documents';
const SEALED = 'credential-evidence';
const LINK_SECONDS = 300;

const request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('seal'), path: z.string().refine(isEvidencePath) }).strict(),
  z.object({ action: z.literal('open'), credentialId: z.guid() }).strict(),
]);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function refuse(status: number, error: string): Response {
  log.warn('refused', { reason: error });
  return json(status, { error });
}

/** Database refusals the app knows how to explain; anything else is a retry. */
function databaseError(error: { code?: string; message?: string }): Response {
  if (error.code === '42501') return refuse(403, 'FORBIDDEN');
  if (error.message === 'SCANNER_NOT_CONFIGURED') return refuse(503, error.message);
  const known = ['DOCUMENT_MISSING', 'DOCUMENT_CHANGED', 'DOCUMENT_QUARANTINED'].find(
    (code) => code === error.message,
  );
  return known ? refuse(409, known) : refuse(503, 'RETRY_LATER');
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(
  serveLogged('credential-documents', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });

    const authorization = req.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) return json(401, { error: 'UNAUTHENTICATED' });

    const url = Deno.env.get('SUPABASE_URL')!;
    const options = { auth: { persistSession: false, autoRefreshToken: false } };
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      ...options,
      global: { headers: { Authorization: authorization } },
    });
    const { data: userData, error: userError } = await caller.auth.getUser(authorization.slice(7));
    if (userError || !userData.user) return json(401, { error: 'UNAUTHENTICATED' });
    const userId = userData.user.id;

    let body: unknown;
    try {
      const text = await readLimited(req, 2048);
      if (text === null) return json(413, { error: 'TOO_LARGE' });
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'INVALID_REQUEST' });
    }
    const parsed = request.safeParse(body);
    if (!parsed.success) return json(400, { error: 'INVALID_REQUEST' });

    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options);
    const sealed = service.storage.from(SEALED);

    try {
      if (parsed.data.action === 'seal') {
        const { path } = parsed.data;
        const allowed = await caller.schema('api').rpc('authorize_evidence_seal', { p_path: path });
        if (allowed.error) return databaseError(allowed.error);

        const scannerUrl = Deno.env.get('SCANNER_URL');
        const scannerToken = Deno.env.get('SCANNER_TOKEN');
        const scanner = scannerConfig(scannerUrl, scannerToken);
        // Wrong settings are never treated as "no scanner".
        if (!scanner && (scannerUrl || scannerToken)) return refuse(503, 'SCANNER_NOT_CONFIGURED');
        if (!scanner && !maySkipScan(url, Deno.env.get('ALLOW_UNSCANNED_DOCUMENTS'))) {
          return refuse(503, 'SCANNER_NOT_CONFIGURED');
        }

        // A retry after a lost answer finds the sealed copy: it is recorded as it is, never replaced.
        const existing = await sealed.download(path);
        // Only a confirmed "not found" means missing: a temporary error must not look like a lost document.
        if (existing.error && !isNotFound(existing.error)) return refuse(503, 'RETRY_LATER');
        let source = existing.data;
        if (!source) {
          const upload = await service.storage.from(UPLOADS).download(path);
          if (upload.error) {
            return isNotFound(upload.error)
              ? refuse(409, 'DOCUMENT_MISSING')
              : refuse(503, 'RETRY_LATER');
          }
          source = upload.data;
        }
        const bytes = new Uint8Array(await source.arrayBuffer());
        const mime = detectType(bytes, path);
        if (!mime) {
          // A refused file is not kept.
          await service.storage.from(UPLOADS).remove([path]);
          return refuse(422, 'INVALID_DOCUMENT');
        }
        const hash = await sha256(bytes);
        if (scanner) {
          const result = await scanBytes(bytes, hash, scanner);
          if (result === 'failed') return refuse(503, 'SCAN_UNAVAILABLE');
          if (result === 'unscannable') {
            // Trying the same file again cannot work, so it is not kept. A copy sealed earlier is not changed.
            await service.storage.from(UPLOADS).remove([path]);
            return refuse(422, 'UNSCANNABLE_DOCUMENT');
          }
          if (result === 'infected') {
            // Not recorded. Newer virus definitions may find something in a document that was sealed earlier: that
            // copy is kept as evidence but blocked, and reviewers are told. If the block cannot be recorded, the
            // upload is kept too, and a retry finds the document again.
            if (existing.data) {
              const blocked = await service
                .schema('api')
                .rpc('quarantine_evidence', { p_path: path, p_sha256: hash });
              if (blocked.error) {
                log.error('quarantine_not_recorded');
                return refuse(503, 'RETRY_LATER');
              }
            }
            await service.storage.from(UPLOADS).remove([path]);
            return refuse(422, 'INFECTED_DOCUMENT');
          }
        }
        if (!existing.data) {
          // The same bytes are checked, hashed and stored: nothing is read again from the applicant's bucket.
          // upsert false: if another request sealed this path first, this one fails and a retry records that copy.
          const copy = await sealed.upload(path, bytes, { contentType: mime, upsert: false });
          if (copy.error) return refuse(503, 'RETRY_LATER');
        }

        const recorded = await service.schema('api').rpc('record_sealed_evidence', {
          p_user_account_id: userId,
          p_path: path,
          p_sha256: hash,
          p_size_bytes: bytes.length,
          p_mime_type: mime,
          p_scan_status: scanner ? 'clean' : 'skipped_local',
        });
        if (recorded.error) return databaseError(recorded.error);
        // Best effort: a leftover upload is never used again.
        await service.storage.from(UPLOADS).remove([path]);
        return json(200, { ok: true });
      }

      // open: the database checks the reviewer, audits the access and chooses the path.
      const { credentialId } = parsed.data;
      const opened = await caller
        .schema('api')
        .rpc('open_credential_document', { p_credential_id: credentialId });
      if (opened.error) return databaseError(opened.error);
      const path: unknown = opened.data;
      if (!isEvidencePath(path)) return refuse(409, 'DOCUMENT_MISSING');

      const link = await sealed.createSignedUrl(path, LINK_SECONDS, { download: true });
      if (link.error) return refuse(503, 'RETRY_LATER');
      // Recorded before the link is handed over: no view on record, no link.
      const viewed = await service.schema('api').rpc('record_document_view', {
        p_reviewer_id: userId,
        p_credential_id: credentialId,
        p_path: path,
      });
      if (viewed.error) return databaseError(viewed.error);
      // Only path and token: inside the local stack the host is an internal name.
      const signed = new URL(link.data.signedUrl);
      return json(200, { signedPath: signed.pathname + signed.search });
    } catch {
      return refuse(503, 'RETRY_LATER');
    }
  }),
);
