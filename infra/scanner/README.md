# Malware scanner (self-hosted ClamAV)

Checks clinicians' certificates and diplomas before they are sealed. The documents contain personal data, so they
go only to a server JoRapha controls (owner decision, 2026-12-01).

```text
Edge Function credential-documents --HTTPS + token--> Caddy --> scanner (Node) --> clamd
```

**Credential uploads stay closed on hosted projects until every step below is done.**

## How it fails

Every problem refuses the file for now. None of them lets it through: no scanner settings, wrong token, timeout,
busy, any unexpected answer, virus definitions older than 72 hours, or an answer about different bytes (the hash does
not match). A file that cannot be scanned completely
(encrypted, or too large once unpacked) is also refused. An infected file is deleted from the upload area and is never
sealed. If a later scan finds malware in a document that was already sealed, the document is kept but can no longer be
opened or used for a decision, and reviewers are told.

## Set up

1. **Privacy and legal review** of the server's location, host and access (playbook section 12, ADR-004). Record it.
2. Create a server with at least 8 GB of memory, no swap, disk encryption, automatic security updates and a firewall open only
   on ports 80 and 443 (SSH limited to your own address). Point a DNS name to it.
3. Copy this folder to the server. Copy `.env.example` to `.env`, fill it in and run `chmod 600 .env`. Pin each image
   by digest, checked on its publisher's official page. Run `docker compose config --images`: every line must
   contain `@sha256:`, or stop.
4. Run `docker compose up -d`. The first start downloads the virus definitions and can take several minutes. Wait
   until `https://<host>/health` answers `{"ok":true}`.
5. Test with the harmless EICAR test file from eicar.org, never with real malware or a real document. `/scan` must
   answer `"status":"infected"`. Then test a harmless PDF, which must answer `"status":"clean"`, and a wrong token,
   which must answer 401. Also
   test a harmless password-protected PDF and a harmless zip of up to
   10 MB that unpacks to more than 100 MB. **Both must be refused with 503, never `clean`.** If one is
   clean, the limits in `clamd.conf` are not active: do not continue. Then run
   `docker compose exec clamav sh -c 'ls -A /tmp'`, which must print nothing.
6. Store the Edge Function secrets `SCANNER_URL` (`https://<host>/scan`) and `SCANNER_TOKEN`. Never put them in code,
   prompts or commits. Deploy the function through the normal pipeline.
7. Monitor `/health` and alert on anything except 200.
8. Only then open uploads: a reviewed migration that sets `provider.evidence_upload_gate.uploads_enabled` to true and
   names the privacy review. Staging first, with synthetic files.

## Keep it running

- Update the pinned images every month and after security notices, then repeat step 5.
- To replace the token, change it on the server and in the function secrets. Uploads fail safely in between.
- If the server may have been accessed by someone else, close uploads first (a migration that sets the gate to
  false), then follow the incident process.

ClamAV finds known malware. It cannot prove that a document is safe or genuine, so reviewers still check every
document.
