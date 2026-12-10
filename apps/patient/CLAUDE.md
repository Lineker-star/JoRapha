# apps/patient — patient and caregiver app (Expo)

Read the root `CLAUDE.md` first. The Cursor version of these rules is `.cursor/rules/30-mobile-offline.mdc`.

- Offline-first: the directory copy, the patient's own record and dependants' records (when authorized) are read
  from the encrypted local database. Writes are queued with a client UUID and an idempotency key and sent through
  `sync-ingest` only from a registered, non-revoked device.
- Honest states: "Saved on this phone – not yet sent", syncing, synced, rejected, conflict. An appointment request
  is never shown as confirmed before the clinician accepts it.
- The app lock (PIN, optional biometrics) belongs to one account; the PIN limit holds after a restart.
- Budget on a low-cost Android phone: cold start ≤ 5 s, local save ≤ 3 s, offline profile ≤ 2 s.
- Bundle ids: `cm.jorapha.patient` (iOS and Android). Builds go through EAS.
- Every string from `packages/i18n` (`{{name}}` placeholders); synthetic data only.
