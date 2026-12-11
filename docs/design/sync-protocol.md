# Sync protocol v2 (Step 4.1)

**For:** developers of the two Expo apps and of `sync-ingest`. **Code:** `supabase/migrations/0032_sync_protocol.sql`
(`api.sync_batch`), `supabase/functions/sync-ingest`, `packages/sync/src/protocol.ts`.

## Request

`POST /functions/v1/sync-ingest` with the user's JWT:

```json
{
  "protocol": 2,
  "device_id": "<uuid>",
  "ops": [
    {
      "op_id": "<uuid>",
      "idempotency_key": "<uuid>",
      "local_seq": 7,
      "schema_version": 1,
      "entity": "household",
      "action": "insert",
      "payload": { "id": "<uuid>", "...": "..." },
      "client_created_at": "2026-12-11T10:00:00Z",
      "base_row_version": 3
    }
  ]
}
```

At most 100 operations and 1 MB per request (`makeBatches` splits the queue). `op_id` and `idempotency_key` are created
once when the record is saved on the phone and never change on retry (OFF-004).

## Answer per operation

| status      | meaning                                                            | phone shows |
| ----------- | ------------------------------------------------------------------ | ----------- |
| `accepted`  | applied; `row_version` returned                                    | synced      |
| `duplicate` | received before; `first_status` is the first answer                | that state  |
| `rejected`  | not applied; `reason_code` and `remedy` (i18n key `sync.remedy.*`) | rejected    |
| `conflict`  | not applied as sent; `server_version`, maybe `review_id`           | conflict    |

Whole-batch answers: `401` sign in again · `403 DEVICE_REVOKED` wipe local data and keys, sign out ·
`403 DEVICE_UNKNOWN` re-register the device · `413` too large: send it again in two halves · `400` client bug (queue kept, shown) · `503` retry
with backoff (5 s doubling, max 15 min). Nothing is removed from the phone's queue until an answer for that operation
arrives, and an operation the answer does not mention stays pending (`applyResults`).

## Entities and conflict policy (TA §7.3)

| entity                | actions              | rule                                                                                                                                                                      |
| --------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `household`           | insert, field_update | CHW catchment only; stale `base_row_version` or catchment change → conflict                                                                                               |
| `patient_profile`     | field_update         | contact fields merged field by field; names, birth date, sex → identity-correction review                                                                                 |
| `appointment_request` | request              | through `api.request_appointment`: a request, never a confirmed booking                                                                                                   |
| `visit`               | insert               | CHW app only; household in the catchment, activity assigned and approved, form approved; answers checked against the form; danger signs computed on the server (Step 4.3) |
| anything else         | —                    | `UNSUPPORTED_ENTITY` (signed notes web-only; stock, payments, consent server-authoritative)                                                                               |

Server time is `received_at`; the device clock is kept as `client_created_at` only. Every operation is stored in
`sync.operation` (payload hash, never the payload) and in the audit trail.

## Not yet

- Attachments (resumable upload with a signed URL and SHA-256 check): waits for the malware scanner.
- CHW visits, members and screening observations: Step 4.3, with versioned form definitions.
- The Step 1.4 household endpoint (protocol v1) stays until the CHW app moves to v2 (Step 4.2).

## Device and fingerprint rules

- Households come only from CHW-app devices; profiles and booking requests only from patient-app devices.
- Patient profile contact fields carry the `previous` values the phone saw: unchanged on the server → applied, changed since → conflict (the phone keeps its value). Identity fields are sent as a separate operation (`splitProfileChange`).
- The idempotency fingerprint covers entity, action, payload and base version (not the envelope). A mismatch answer also gives `first_status`.
- A malformed operation is logged under server-made ids, so resending it never blocks the queue. An applied change that cannot be logged aborts the batch, and the resend then gets `duplicate`.
- Conflict values stay on the phone until resolved; the server keeps only which fields conflicted.
