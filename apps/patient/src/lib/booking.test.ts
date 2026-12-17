import { beforeEach, describe, expect, it, vi } from 'vitest';

import { cancelVisit, createRequestIds, loadFreeTimes, requestMove, requestVisit } from './booking';

const rpc = vi.hoisted(() => vi.fn<(name: string, args: unknown) => Promise<unknown>>());
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('./supabase', () => ({ supabase: { schema: () => ({ rpc }) } }));

const slot = {
  slot_id: '00000000-0000-4000-8000-000000000001',
  starts_at: '2026-12-18T07:00:00+00:00',
  ends_at: '2026-12-18T07:30:00+00:00',
  channel: 'in_person' as const,
  connectivity: 'none' as const,
  practitioner_id: '00000000-0000-4000-8000-000000000002',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  price_xaf: 2000,
  price_source: 'facility_approved' as const,
  price_updated_at: '2026-12-01T07:00:00+00:00',
  specialty_code: null,
};
const ids = { appointment: 'a', key: 'k' };

beforeEach(() => {
  rpc.mockReset();
});

describe('booking from the phone', () => {
  it('sends the price that was shown, and the ids of the request', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'created' }, error: null });
    expect(await requestVisit(slot, 'p', ids)).toEqual({ done: true });
    expect(rpc).toHaveBeenCalledWith('request_appointment', {
      p_appointment_id: 'a',
      p_idempotency_key: 'k',
      p_slot_id: slot.slot_id,
      p_patient_id: 'p',
      p_accepted_price_xaf: 2000,
    });
  });

  it('says why the database refused', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'refused', code: 'SLOT_TAKEN' }, error: null });
    expect(await requestMove(slot, 'old', ids)).toEqual({ done: false, error: 'slotTaken' });
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'NOT_ALLOWED' } });
    expect(await cancelVisit('a')).toEqual({ done: false, error: 'notAllowed' });
  });

  it('never calls a lost or unreadable answer booked or refused', async () => {
    const unconfirmed = { done: false, error: 'unconfirmed' };
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await requestVisit(slot, 'p', ids)).toEqual(unconfirmed);
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '', message: 'Network request failed' },
    });
    expect(await requestVisit(slot, 'p', ids)).toEqual(unconfirmed);
    rpc.mockResolvedValueOnce({ data: { surprise: true }, error: null });
    expect(await requestVisit(slot, 'p', ids)).toEqual(unconfirmed);
  });

  it('keeps the ids until a final answer, and never shares them between requests', () => {
    let n = 0;
    const requests = createRequestIds(() => `id${++n}`);
    const first = requests.of('slot1:ama');
    expect(requests.of('slot1:bih')).not.toEqual(first);
    requests.settle('slot1:ama', { done: false, error: 'unconfirmed' });
    expect(requests.of('slot1:ama')).toEqual(first);
    requests.settle('slot1:ama', { done: false, error: 'tryAgain' });
    expect(requests.of('slot1:ama')).toEqual(first);
    requests.settle('slot1:ama', { done: false, error: 'priceChanged' });
    expect(requests.of('slot1:ama')).not.toEqual(first);
  });

  it('fails on an unexpected list instead of showing no free time', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(loadFreeTimes()).rejects.toThrow();
    rpc.mockResolvedValueOnce({ data: [{ slot_id: 'x' }], error: null });
    await expect(loadFreeTimes()).rejects.toThrow();
    rpc.mockResolvedValueOnce({ data: [slot], error: null });
    expect(await loadFreeTimes()).toHaveLength(1);
  });
});
