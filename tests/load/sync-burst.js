// k6 load test (playbook 14.1): the morning sync burst, when every CHW's phone sends the day's records at once.
// Each virtual user is one CHW phone (tests/load/fixtures.sql; PHONES phones over at most 25 accounts, the local Auth
// sign-in limit) sending BATCHES batches of OPS new households through the real path: Supabase Auth sign-in, then sync-ingest (protocol v2), then api.sync_batch. Every 5th batch is sent
// twice, as a phone that retried; the second answer must be all "duplicate".
// LOCAL STACK ONLY for now: the accounts use the public local password. See tests/load/README.md.
import { check, fail } from 'k6';
import crypto from 'k6/crypto';
import http from 'k6/http';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:54321';
const ANON_KEY = __ENV.ANON_KEY;
const PHONES = Number(__ENV.PHONES || 40);
const ACCOUNTS = Math.min(PHONES, 25);
const BATCHES = Number(__ENV.BATCHES || 10);
const OPS = Number(__ENV.OPS || 20);
const PASSWORD = 'JoRapha-Local-Only-2026!'; // local stack only (supabase/seed.sql)

export const options = {
  scenarios: {
    morning_burst: {
      executor: 'per-vu-iterations',
      vus: PHONES,
      iterations: BATCHES,
      maxDuration: '10m',
    },
  },
  thresholds: {
    'http_req_failed{name:sync}': ['rate<0.01'],
    'http_req_duration{name:sync}': ['p(95)<5000'],
    checks: ['rate>0.999'],
  },
  setupTimeout: '5m',
};

/** md5-derived UUID, the same as md5(text)::uuid in Postgres (fixtures.sql). */
function uuidOf(text) {
  const h = crypto.md5(text, 'hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function setup() {
  if (!ANON_KEY) fail('ANON_KEY is not set (supabase status -o env)');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE_URL)) {
    fail(
      `refusing ${BASE_URL}: this test signs in with the public local password and runs on the local stack only`,
    );
  }
  const tokens = [];
  for (let i = 1; i <= ACCOUNTS; i++) {
    const res = http.post(
      `${BASE_URL}/auth/v1/token?grant_type=password`,
      JSON.stringify({ email: `load.chw.${i}@jorapha.test`, password: PASSWORD }),
      {
        headers: { apikey: ANON_KEY, 'content-type': 'application/json' },
        tags: { name: 'sign_in' },
      },
    );
    if (res.status !== 200) fail(`sign-in of load CHW ${i} failed: ${res.status}`);
    tokens.push(res.json('access_token'));
  }
  return { tokens };
}

function batch(phone, account, round) {
  const deviceId = uuidOf(`load-device-${phone}`);
  const catchmentId = uuidOf(`load-catchment-${account}`);
  const ops = [];
  for (let n = 1; n <= OPS; n++) {
    const key = `load-${phone}-${round}-${n}`;
    ops.push({
      op_id: uuidOf(`op-${key}`),
      idempotency_key: key,
      local_seq: round * OPS + n,
      schema_version: 1,
      entity: 'household',
      action: 'insert',
      client_created_at: new Date().toISOString(),
      payload: {
        id: uuidOf(`hh-${key}`),
        catchment_id: catchmentId,
        name_or_head: `Load household ${n}`,
      },
    });
  }
  return { protocol: 2, device_id: deviceId, ops };
}

function send(token, body) {
  return http.post(`${BASE_URL}/functions/v1/sync-ingest`, JSON.stringify(body), {
    headers: {
      authorization: `Bearer ${token}`,
      apikey: ANON_KEY,
      'content-type': 'application/json',
    },
    tags: { name: 'sync' },
    timeout: '30s',
  });
}

function statuses(res) {
  try {
    return (res.json('results') || []).map((r) => r && r.status);
  } catch {
    return [];
  }
}

export default function (data) {
  const phone = __VU; // 1..PHONES
  const account = ((phone - 1) % ACCOUNTS) + 1;
  const round = __ITER + 1;
  const token = data.tokens[account - 1];
  const body = batch(phone, account, round);

  const first = send(token, body);
  check(first, {
    'batch answered 200': (r) => r.status === 200,
    'every operation accepted': (r) => {
      const s = statuses(r);
      return s.length === OPS && s.every((x) => x === 'accepted' || x === 'duplicate');
    },
  });

  if (round % 5 === 0) {
    const again = send(token, body);
    check(again, {
      'resent batch answered 200': (r) => r.status === 200,
      'resent batch all duplicate': (r) => {
        const s = statuses(r);
        return s.length === OPS && s.every((x) => x === 'duplicate');
      },
    });
  }
}
