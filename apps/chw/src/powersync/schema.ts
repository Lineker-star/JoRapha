import { column, Schema, Table } from '@powersync/react-native';

// Synced from Postgres by the sync rules in powersync/sync-rules.yaml.
const catchments = new Table({
  name: column.text,
});

const households = new Table(
  {
    catchment_id: column.text,
    name_or_head: column.text,
    village: column.text,
    lat: column.real,
    lng: column.real,
    member_count: column.integer,
    row_version: column.integer, // server version (synced)
    base_row_version: column.integer, // client-only: version an edit was based on (sent with PATCH)
    client_created_at: column.text, // device-reported, never audit time
    op_id: column.text, // client-only: operation id of the last local write
  },
  { indexes: { by_catchment: ['catchment_id'] } },
);

// Local-only: the sync state shown in the UI per record (pending, syncing, synced, rejected, conflict).
const household_sync_status = new Table(
  {
    state: column.text,
    reason_code: column.text,
    label: column.text,
    updated_at: column.text,
  },
  { localOnly: true },
);

// Local-only, encrypted with the rest of the database: the change a CHW made that the server answered with a
// conflict. The next download replaces the household row with the server's version, so the CHW's values are kept
// here until a supervisor resolves the conflict (the server keeps only which fields conflicted).
const sync_conflict_copy = new Table(
  {
    entity: column.text,
    entity_id: column.text,
    payload: column.text, // JSON of the operation's payload
    reason_code: column.text,
    created_at: column.text,
  },
  { localOnly: true },
);

// Step 4.3. Insert-only: a visit goes to the (encrypted) upload queue and is never downloaded back; the server
// checks it and computes the danger signs itself.
const visits = new Table(
  {
    household_id: column.text,
    activity_code: column.text,
    form_id: column.text,
    answers: column.text, // JSON
    referral_requested: column.integer,
    referral_facility_id: column.text,
    visited_at: column.text,
    client_created_at: column.text,
    op_id: column.text,
  },
  { insertOnly: true },
);

// Local-only: what this CHW recorded (plan and recent visits; kept 30 days) and each visit's sync state.
const visit_log = new Table(
  {
    household_id: column.text,
    household_name: column.text,
    activity_code: column.text,
    danger_signs: column.text, // JSON list, computed on the phone to warn before syncing
    created_at: column.text,
  },
  { localOnly: true },
);
const visit_sync_status = new Table(
  { state: column.text, reason_code: column.text, label: column.text, updated_at: column.text },
  { localOnly: true },
);

// Local-only: forms, activities, facility phones and review states from api.chw_reference (one row, id 'current').
const reference_cache = new Table(
  { json: column.text, saved_at: column.text },
  { localOnly: true },
);

export const AppSchema = new Schema({
  catchments,
  households,
  household_sync_status,
  sync_conflict_copy,
  visits,
  visit_log,
  visit_sync_status,
  reference_cache,
});

export type HouseholdRow = {
  id: string;
  catchment_id: string | null;
  name_or_head: string | null;
  village: string | null;
  lat: number | null;
  lng: number | null;
  member_count: number | null;
  row_version: number | null;
  client_created_at: string | null;
};
