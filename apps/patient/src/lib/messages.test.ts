import { beforeEach, describe, expect, it, vi } from 'vitest';

import { arrived, loadThread, pendingFor, sendMessage, ThreadRefused } from './messages';

const rpc = vi.hoisted(() => vi.fn<(name: string, args: unknown) => Promise<unknown>>());
vi.mock('./supabase', () => ({ supabase: { schema: () => ({ rpc }) } }));

const A = '00000000-0000-4000-8000-0000000000a1';
const M = '00000000-0000-4000-8000-0000000000b2';

const thread = (messages: unknown[] = []) => ({
  patient: {
    family_name: 'Patient',
    given_names: 'Test',
    birth_date: '1990-01-01',
    birth_date_precision: 'year',
    sex: null,
    jorapha_id: null,
  },
  side: 'patient',
  channel: 'chat',
  status: 'confirmed',
  starts_at: '2026-12-20T08:00:00+00:00',
  ends_at: '2026-12-20T08:30:00+00:00',
  can_send: true,
  uploads_open: false,
  clinician: 'Dr Test',
  organization: 'Test Hospital',
  organization_phone: null,
  messages,
});
const message = (id: string, mine: boolean) => ({
  id,
  sender_side: mine ? 'patient' : 'clinician',
  mine,
  body: 'Hello',
  sender_name: null,
  relationship: null,
  attachment: null,
  created_at: '2026-12-20T08:01:00+00:00',
});

beforeEach(() => {
  rpc.mockReset();
});

describe('reading a thread', () => {
  it('returns the thread of the visit', async () => {
    rpc.mockResolvedValue({ data: thread([message(M, false)]), error: null });
    const t = await loadThread(A);
    expect(rpc).toHaveBeenCalledWith('consultation_messages', { p_appointment_id: A });
    expect(t.messages).toHaveLength(1);
  });

  it('is refused when the server says so, never shown as an empty thread', async () => {
    rpc.mockResolvedValue({ data: { error: 'not_allowed' }, error: null });
    await expect(loadThread(A)).rejects.toBeInstanceOf(ThreadRefused);
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'NOT_ALLOWED' } });
    await expect(loadThread(A)).rejects.toBeInstanceOf(ThreadRefused);
  });

  it('fails, not refused, on a lost answer or an unreadable one', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '', message: 'Failed to fetch' } });
    await expect(loadThread(A)).rejects.not.toBeInstanceOf(ThreadRefused);
    rpc.mockResolvedValue({ data: { messages: 'x' }, error: null });
    await expect(loadThread(A)).rejects.toThrow();
  });
});

describe('the id of a message', () => {
  const ids = ['id-1', 'id-2'];
  const next = () => ids.shift() ?? 'id-x';

  it('keeps its id while the text is the same, and takes a new one when it changes', () => {
    const first = pendingFor(null, '  Hello ', next);
    expect(first).toEqual({ id: 'id-1', body: 'Hello' });
    expect(pendingFor(first, 'Hello', next)).toBe(first);
    expect(pendingFor(first, 'Hello again', next)).toEqual({ id: 'id-2', body: 'Hello again' });
  });

  it('knows an unconfirmed message arrived only from the thread, whatever the letter case', () => {
    const pending = { id: M.toUpperCase(), body: 'Hello' };
    expect(arrived(thread([message(M, true)]) as never, pending)).toBe(true);
    expect(arrived(thread([message(M, false)]) as never, pending)).toBe(false);
    expect(arrived(thread([]) as never, pending)).toBe(false);
  });
});

describe('sending', () => {
  const pending = { id: M, body: 'Hello' };

  it('sends the text with its id, text only', async () => {
    rpc.mockResolvedValue({ data: { id: M }, error: null });
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: true });
    expect(rpc).toHaveBeenCalledWith('send_consultation_message', {
      p_id: M,
      p_appointment_id: A,
      p_body: 'Hello',
      p_attachment_name: null,
      p_with_attachment: false,
    });
  });

  it('says a refusal plainly', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'NOT_NOW' } });
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: false, error: 'notNow' });
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'NOT_ALLOWED' } });
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: false, error: 'notAllowed' });
  });

  it('never calls a lost or unknown answer a refusal or a success', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '', message: 'Failed to fetch' } });
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: false, error: 'unconfirmed' });
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: false, error: 'unconfirmed' });
    rpc.mockRejectedValue(new Error('offline'));
    await expect(sendMessage(A, pending)).resolves.toEqual({ done: false, error: 'unconfirmed' });
  });
});
