#!/usr/bin/env bash
# Step 3.1 acceptance test: two real sessions request the same slot at the same moment, ROUNDS times.
# Exactly one request may succeed each time (the other is refused as SLOT_TAKEN). LOCAL/CI stack only.
set -euo pipefail

# Fixed local address (Supabase CLI stack): the script inserts fixtures and must never reach a hosted database.
DB="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
ROUNDS="${ROUNDS:-20}"
HERE="$(cd "$(dirname "$0")" && pwd)"

psql "$DB" -v ON_ERROR_STOP=1 -q -f "$HERE/booking_race_setup.sql" > /dev/null

request() { # $1 user, $2 patient, $3 slot
  psql "$DB" -v ON_ERROR_STOP=1 -Atq <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"$1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select api.request_appointment(gen_random_uuid(), gen_random_uuid(), '$3', '$2', 0) ->> 'outcome';
commit;
SQL
}

failures=0
for round in $(seq 1 "$ROUNDS"); do
  slot=$(psql "$DB" -Atq -c "select s.id from scheduling.slot as s
    where s.practitioner_id = '00000000-0000-4000-8000-7e0000000001' and s.status = 'open'
      and s.starts_at > now() + interval '3 hours'
      and not exists (select 1 from scheduling.appointment as a where a.slot_id = s.id)
    order by s.starts_at limit 1")
  out_a=$(mktemp); out_b=$(mktemp)
  request 00000000-0000-4000-8000-7a0000000001 00000000-0000-4000-8000-7d0000000001 "$slot" > "$out_a" &
  pid_a=$!
  request 00000000-0000-4000-8000-7a0000000002 00000000-0000-4000-8000-7d0000000002 "$slot" > "$out_b" &
  pid_b=$!
  wait "$pid_a"; wait "$pid_b"
  outcomes="$(grep -hE '^(created|refused)$' "$out_a" "$out_b" | sort | tr '\n' ' ')"
  live=$(psql "$DB" -Atq -c "select count(*) from scheduling.appointment where slot_id = '$slot'
    and status in ('requested', 'confirmed', 'checked_in', 'in_progress')")
  if [ "$outcomes" != "created refused " ] || [ "$live" != "1" ]; then
    echo "round $round: outcomes [$outcomes] live appointments $live (expected one created, one refused)" >&2
    failures=$((failures + 1))
  fi
  # Free both patients' request limit for the next round.
  psql "$DB" -q -c "update scheduling.appointment set status = 'declined', reason_code = 'declined'
    where slot_id = '$slot' and status = 'requested'" > /dev/null
  rm -f "$out_a" "$out_b"
done

# The limit of 3 unanswered requests holds under parallel calls (6 at once for 6 different slots).
pids=()
for slot in $(psql "$DB" -Atq -c "select s.id from scheduling.slot as s
    where s.practitioner_id = '00000000-0000-4000-8000-7e0000000001' and s.status = 'open'
      and s.starts_at > now() + interval '3 hours'
      and not exists (select 1 from scheduling.appointment as a where a.slot_id = s.id)
    order by s.starts_at limit 6"); do
  request 00000000-0000-4000-8000-7a0000000001 00000000-0000-4000-8000-7d0000000001 "$slot" > /dev/null &
  pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid"; done
held=$(psql "$DB" -Atq -c "select count(*) from scheduling.appointment
  where patient_id = '00000000-0000-4000-8000-7d0000000001' and status = 'requested'")
if [ "$held" != "3" ]; then
  echo "request limit: $held unanswered requests after 6 parallel calls (expected 3)" >&2
  failures=$((failures + 1))
fi

if [ "$failures" -gt 0 ]; then
  echo "booking race: $failures of $ROUNDS rounds failed" >&2
  exit 1
fi
echo "booking race: $ROUNDS rounds, exactly one booking each time; the request limit held under parallel calls"
