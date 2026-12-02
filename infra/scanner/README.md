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
(encrypted, or too large once unpacked) is also refused, and the applicant is asked for a different version. An infected file is deleted from the upload area and is never
sealed. If a later scan finds malware in a document that was already sealed, the document is kept but can no longer be
opened or used for a decision, and reviewers are told.

## Set up

1. **Privacy and legal review** of the server's location, host and access (playbook section 12, ADR-004). Record it.
2. Create a server with at least 8 GB of memory, no swap, disk encryption, automatic security updates and a firewall open only
   on ports 80 and 443 (SSH limited to your own address). Point a DNS name to it.
3. Copy this folder to the server. Copy `.env.example` to `.env`, fill it in and run `chmod 600 .env`. Pin each image
   by digest, checked on its publisher's official page. Run `docker compose config --images`: every line must
   contain `@sha256:`, or stop.
4. Run `docker compose up -d`. The first start downloads the virus definitions and can take several minutes. Until
   all three files are there (`main`, `daily` and `bytecode`), clamd stops and restarts, and `/health` answers 503.
   - `docker compose exec updates ls -l /var/lib/clamav` must list all three, each as `.cvd` or `.cld`.
   - Run `docker compose restart clamav` and wait until `https://<host>/health` answers `{"ok":true}`.
   - Compare the number of loaded signatures in `docker compose logs clamav` with the total of the three databases
     (`sigtool --info` on each file). If it is much lower, do not continue.
5. Test only with the files below, never with real malware or a real document. **If any result differs, do not
   continue:** the settings in `clamd.conf` may not be active.

   | Test                                                                                       | `/scan` must answer      |
   | ------------------------------------------------------------------------------------------ | ------------------------ |
   | The harmless EICAR test file from eicar.org                                                | `"status":"infected"`    |
   | A harmless PDF                                                                             | `"status":"clean"`       |
   | A harmless password-protected PDF                                                          | `"status":"unscannable"` |
   | A harmless zip of up to 10 MB holding varied files, each under 11 MB, over 100 MB in total | `"status":"unscannable"` |
   | A wrong token                                                                              | 401                      |

   Then check the protections:
   - `swapon --show` on the server prints nothing. Check again after restarting the server.
   - `docker compose exec clamav grep ' /tmp ' /proc/mounts` shows `tmpfs`, and `ls -A /tmp` there prints nothing.
   - `docker inspect` on the clamav container shows the numeric user, `"ReadonlyRootfs": true`, `CapDrop` with `ALL`,
     equal `Memory` and `MemorySwap` values, and `/var/lib/clamav` with `"RW": false`. Its only network is
     `jorapha-scanner_scan`, and `docker network inspect jorapha-scanner_scan` shows `"Internal": true`.

6. Store the Edge Function secrets `SCANNER_URL` (`https://<host>/scan`) and `SCANNER_TOKEN`. Never put them in code,
   prompts or commits. Deploy the function through the normal pipeline.
7. Monitor `/health` and alert on anything except 200.
8. Only then open uploads: a reviewed migration that sets `provider.evidence_upload_gate.uploads_enabled` to true and
   names the privacy review. Staging first, with synthetic files.

## Keep it running

- Update the pinned images every month and after security notices, then repeat steps 4 and 5. Do the same if the
  definitions volume is created again.
- A sealed document is scanned again only when its owner retries sealing it. This is not continuous monitoring.
- To replace the token, change it on the server and in the function secrets. Uploads fail safely in between.
- If the server may have been accessed by someone else, close uploads first (a migration that sets the gate to
  false), then follow the incident process.

ClamAV finds known malware. It cannot prove that a document is safe or genuine, so reviewers still check every
document.
