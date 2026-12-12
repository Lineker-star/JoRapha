#!/usr/bin/env bash
# Starts a disposable local Supabase stack, loads the fixture, serves ai-gateway and runs the evaluation set against it.
#   bash tests/ai-eval/stack/evaluate.sh mock|model [repeat]
# Run from the repository root (CI does). "model" needs ANTHROPIC_API_KEY in the environment: it goes to the local
# function only, through a file that is deleted as soon as the function runs.
set -euo pipefail

target=${1:?mock or model}
repeat=${2:-1}
work=$(mktemp -d)
pids=()
started=
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -rf "$work"; [ -z "$started" ] || supabase stop --no-backup > /dev/null 2>&1 || true' EXIT
fail() {
  echo "::error title=AI evaluation::$1"
  exit 1
}

case "$target" in
  mock) ;;
  model) [ -n "${ANTHROPIC_API_KEY:-}" ] || fail 'Add ANTHROPIC_API_KEY to the ai-eval environment first (tests/ai-eval/README.md).' ;;
  *) fail 'mock or model' ;;
esac

# Never a stack that somebody is using: this one is filled with test data and deleted at the end.
! supabase status > /dev/null 2>&1 || fail 'A local Supabase stack is running. Stop it first (pnpm db:stop).'
started=1
supabase start -x studio,imgproxy,vector,logflare,supavisor,realtime,postgres-meta > /dev/null

command -v psql > /dev/null || { sudo apt-get update -q && sudo apt-get install -y -q postgresql-client; }
AI_EVAL_PASSWORD=$(openssl rand -hex 16)
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -q -v password="$AI_EVAL_PASSWORD" \
  -v passages="$(cat tests/ai-eval/passages.json)" -v documents="$(cat tests/ai-eval/documents.json)" \
  -f tests/ai-eval/stack/fixture.sql 2> "$work/psql" || fail "fixture: $(head -c 600 "$work/psql" | tr '\n' ' ')"

supabase status -o env > "$work/status" 2> /dev/null
# shellcheck disable=SC1091
. "$work/status"
export AI_EVAL_PASSWORD AI_EVAL_URL=$API_URL AI_EVAL_ANON_KEY=${ANON_KEY:-$PUBLISHABLE_KEY}

(
  umask 077
  if [ "$target" = mock ]; then
    # The function runs in a container: this name is the machine that started it.
    printf 'ANTHROPIC_API_KEY=mock\nANTHROPIC_BASE_URL=http://host.docker.internal:8787\n' > "$work/function"
  else
    printf 'ANTHROPIC_API_KEY=%s\n' "$ANTHROPIC_API_KEY" > "$work/function"
  fi
)
# Only the function may have the key, not the programs started below.
unset ANTHROPIC_API_KEY
if [ "$target" = mock ]; then
  node tests/ai-eval/src/server.ts > "$work/provider" 2>&1 &
  pids+=($!)
fi

supabase functions serve --env-file "$work/function" > "$work/functions" 2>&1 &
pids+=($!)
# Ready when the new process answers: signed-out callers get 401.
status=000
for _ in $(seq 60); do
  sleep 2
  grep -q 'Serving functions' "$work/functions" || continue
  status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$AI_EVAL_URL/functions/v1/ai-gateway" || true)
  [ "$status" = 401 ] && break
done
rm -f "$work/function"
[ "$status" = 401 ] || fail "ai-gateway does not answer ($status): $(tail -c 600 "$work/functions" | tr '\n' ' ')"

rc=0
node tests/ai-eval/src/run.ts --stack "$target" --repeat "$repeat" 2> "$work/result" || rc=$?
cat "$work/result"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || cat "tests/ai-eval/results/stack-$target.md" >> "$GITHUB_STEP_SUMMARY" || true

if [ "$target" = mock ]; then
  seen=$(curl -s http://127.0.0.1:8787/)
  echo "provider: $seen"
  node -e 'const s = JSON.parse(process.argv[1]); process.exit(s.leaked === 0 && s.requests > 0 ? 0 : 1)' "$seen" ||
    { echo "::error title=AI evaluation::provider received $seen"; rc=1; }
fi
if [ "$rc" -ne 0 ]; then
  grep -vE 'node:|Reparsing|To eliminate|trace-warnings' "$work/result" | head -n 25 |
    while IFS= read -r l; do echo "::error title=AI evaluation::$l"; done
  # Outcomes and error classes only: the function never logs a question.
  grep -oE 'ai-gateway: .*' "$work/functions" | sort | uniq -c | tail -n 12 || true
fi
exit "$rc"
