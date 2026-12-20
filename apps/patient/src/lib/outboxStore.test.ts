import type { Slot } from '@jorapha/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { queuedRequest } from './outbox';

const store = vi.hoisted(() => new Map<string, string>());
const session = vi.hoisted(() => ({
  current: { user: { id: 'user-1' }, access_token: 'token' } as unknown,
}));
const registerDevice = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void store.delete(k)),
  },
}));
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: session.current } }),
      refreshSession: () => Promise.resolve(),
    },
  },
}));
vi.mock('./device', () => ({ registerDevice, getDeviceId: () => Promise.resolve('device-9') }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.4.0' } } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('../config', () => ({ config: { supabaseUrl: 'https://example.test' } }));

const {
  openOutbox,
  keepRequest,
  dismissRefused,
  eraseOutbox,
  forgetListed,
  loadOutbox,
  resetSending,
  sendOutbox,
  updateOutbox,
} = await import('./outboxStore');

const slot = {
  slot_id: '00000000-0000-4000-8000-000000000001',
  starts_at: '2026-12-22T07:00:00+00:00',
  ends_at: '2026-12-22T07:30:00+00:00',
  channel: 'in_person',
  connectivity: 'none',
  practitioner_id: '00000000-0000-4000-8000-000000000002',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  price_xaf: 2000,
  price_source: 'facility_approved',
  price_updated_at: '2026-12-01T07:00:00+00:00',
  specialty_code: null,
} satisfies Slot;

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const item = (appointment = uuid()) =>
  queuedRequest({
    deviceId: 'device-1',
    slot,
    patientId: 'patient-1',
    ids: { appointment, key: uuid() },
    forWho: null,
    now: new Date('2026-12-20T08:00:00Z'),
    uuid,
  });

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);
const answer = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(async () => {
  store.clear();
  fetchMock.mockReset();
  registerDevice.mockClear();
  session.current = { user: { id: 'user-1' }, access_token: 'token' };
  resetSending();
  await eraseOutbox('user-1');
  openOutbox('user-1');
});

describe('sending kept requests', () => {
  it('sends the kept operation unchanged and takes out what was received', async () => {
    const a = item();
    await updateOutbox('user-1', () => [a]);
    fetchMock.mockImplementation(() =>
      answer(200, {
        results: [{ op_id: a.op.op_id, status: 'accepted', reason_code: null, remedy: null }],
      }),
    );
    await sendOutbox('user-1');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://example.test/functions/v1/sync-ingest');
    const body = JSON.parse(String(init?.body)) as { device_id: string; ops: unknown[] };
    // The phone's current id for the account, in the envelope and in each operation; nothing else changes.
    expect(body.device_id).toBe('device-9');
    expect(body.ops).toEqual([{ ...a.op, device_id: 'device-9' }]);
    // Which app and version sent it, so the server can ask an outdated app to update (playbook 13.2).
    expect(new Headers(init?.headers).get('x-jorapha-app-version')).toBe('patient@1.4.0');
    expect(await loadOutbox('user-1')).toEqual([]);
  });

  it('keeps everything on a lost connection or a server fault', async () => {
    const a = item();
    await updateOutbox('user-1', () => [a]);
    fetchMock.mockRejectedValue(new Error('offline'));
    await sendOutbox('user-1');
    expect(await loadOutbox('user-1')).toEqual([a]);
    resetSending();
    fetchMock.mockImplementation(() => answer(503, { error: 'RETRY_LATER' }));
    await sendOutbox('user-1');
    expect(await loadOutbox('user-1')).toEqual([a]);
    resetSending();
    // An app below the minimum version: kept until the updated app sends it.
    fetchMock.mockImplementation(() => answer(426, { error: 'UPDATE_REQUIRED' }));
    await sendOutbox('user-1');
    expect(await loadOutbox('user-1')).toEqual([a]);
  });

  it('waits before trying again after a failure', async () => {
    await updateOutbox('user-1', () => [item()]);
    fetchMock.mockRejectedValue(new Error('offline'));
    await sendOutbox('user-1');
    await sendOutbox('user-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('registers the phone again when the server does not know it, and keeps the request', async () => {
    const a = item();
    await updateOutbox('user-1', () => [a]);
    fetchMock.mockImplementation(() => answer(403, { error: 'DEVICE_UNKNOWN' }));
    await sendOutbox('user-1');
    expect(registerDevice).toHaveBeenCalledWith('user-1');
    expect(await loadOutbox('user-1')).toEqual([a]);
  });

  it('never sends one account’s requests with another account’s session', async () => {
    await updateOutbox('user-1', () => [item()]);
    session.current = { user: { id: 'user-2' }, access_token: 'other' };
    await sendOutbox('user-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a refused request until the person removes it; a waiting one cannot be removed', async () => {
    const a = item('appt-a');
    const b = item('appt-b');
    await updateOutbox('user-1', () => [a, b]);
    fetchMock.mockImplementation(() =>
      answer(200, {
        results: [
          {
            op_id: a.op.op_id,
            status: 'rejected',
            reason_code: 'TOO_LATE',
            remedy: 'sync.remedy.TOO_LATE',
          },
        ],
      }),
    );
    await sendOutbox('user-1');
    const after = await loadOutbox('user-1');
    expect(after.map((i) => i.state)).toEqual(['rejected', 'waiting']);
    await dismissRefused('user-1', 'appt-b');
    await dismissRefused('user-1', 'appt-a');
    expect((await loadOutbox('user-1')).map((i) => i.op.payload.id)).toEqual(['appt-b']);
  });

  it('keeps a request with the ids it was first sent with, once', async () => {
    const ids = { appointment: 'appt-k', key: 'key-k' };
    const input = { slot, patientId: 'patient-1', ids, forWho: 'Test Child' };
    await expect(keepRequest('user-1', input)).resolves.toBe(true);
    await expect(keepRequest('user-1', input)).resolves.toBe(true);
    const kept = await loadOutbox('user-1');
    expect(kept).toHaveLength(1);
    expect(kept[0]?.op.device_id).toBe('device-9');
    expect(kept[0]?.op.payload).toMatchObject({ id: 'appt-k', idempotency_key: 'key-k' });
    expect(kept[0]?.forWho).toBe('Test Child');
  });

  it('keeps nothing for an account signed out meanwhile, or for another account', async () => {
    const input = {
      slot,
      patientId: 'patient-1',
      ids: { appointment: 'a', key: 'k' },
      forWho: null,
    };
    await eraseOutbox('user-1');
    await expect(keepRequest('user-1', input)).resolves.toBe(false);
    openOutbox('user-1');
    session.current = { user: { id: 'user-2' }, access_token: 'other' };
    await expect(keepRequest('user-1', input)).resolves.toBe(false);
    expect(await loadOutbox('user-1')).toEqual([]);
  });

  it('says so when this phone was revoked, instead of waiting for ever', async () => {
    await updateOutbox('user-1', () => [item()]);
    fetchMock.mockImplementation(() => answer(403, { error: 'DEVICE_REVOKED' }));
    await sendOutbox('user-1');
    expect((await loadOutbox('user-1')).map((i) => [i.state, i.reason])).toEqual([
      ['rejected', 'LOCAL_DEVICE_REVOKED'],
    ]);
  });

  it('forgets what the visits list shows', async () => {
    await updateOutbox('user-1', () => [item('appt-a'), item('appt-b')]);
    await forgetListed('user-1', ['APPT-A']);
    expect((await loadOutbox('user-1')).map((i) => i.op.payload.id)).toEqual(['appt-b']);
  });
});
