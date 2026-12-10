# apps/chw — community health worker app (Expo)

Read the root `CLAUDE.md` first. The Cursor version of these rules is `.cursor/rules/30-mobile-offline.mdc`.

- Fully usable offline (PRD-ID-009, OFF-001…010): a CHW downloads only the households of their assigned catchment
  (PowerSync sync rules in `powersync/sync-rules.yaml`), records visits and requests offline, and syncs later.
- Every write: client UUID + idempotency key, through `sync-ingest`; the server re-checks role, catchment, consent
  and the device. A revoked device wipes its local data and signs out.
- A CHW never diagnoses or prescribes; forms come from approved, versioned definitions. Danger signs open the
  approved escalation screen with the facility phone number and never suggest the app is an emergency service.
- Low literacy: large touch targets, icons with labels, minimal typing, FR/EN now.
- Budget on a low-cost Android phone: cold start ≤ 5 s, local save ≤ 3 s, offline profile ≤ 2 s.
- Bundle ids: `cm.jorapha.chw`. Builds go through EAS (`eas.json`, `.github/workflows` manual production build).
