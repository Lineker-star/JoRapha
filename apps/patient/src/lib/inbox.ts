import {
  type Appointment,
  type Caregiver,
  type Move,
  peopleHelped,
  someHidden,
  type Visits,
} from './appointments';
import { supabase } from './supabase';

export interface Notice {
  id: string;
  template_code: string;
  about_date: string;
  read_at: string | null;
}

/** An answer in another shape is an error, never an empty list. */
function list<T>(data: unknown): T[] {
  if (!Array.isArray(data)) throw new Error('unexpected answer');
  return data as T[];
}

/** Throws when anything could not be read: a missing visit must never look like "no visit". */
export async function loadAppointments(): Promise<Visits> {
  const api = supabase.schema('api');
  const links = await api.rpc('my_care_links');
  if (links.error) throw links.error;
  const helped = list<Caregiver>((links.data as { as_caregiver?: unknown } | null)?.as_caregiver);
  const asked = [{}, ...peopleHelped(helped).map((id) => ({ p_patient_id: id }))];
  const [visits, moves] = await Promise.all([
    Promise.all(asked.map((who) => api.rpc('my_appointments', who))),
    Promise.all(asked.map((who) => api.rpc('my_reschedules', who))),
  ]);
  return {
    rows: visits.flatMap((answer, i) => {
      if (answer.error) throw answer.error;
      return list<Omit<Appointment, 'mine'>>(answer.data).map((a) => ({ ...a, mine: i === 0 }));
    }),
    moves: moves.flatMap((m) => (Array.isArray(m.data) ? (m.data as Move[]) : [])),
    movesFailed: moves.some((m) => m.error !== null || !Array.isArray(m.data)),
    someHidden: someHidden(helped),
  };
}

export async function loadNotices(): Promise<Notice[]> {
  const { data, error } = await supabase.schema('api').rpc('my_notifications', { p_limit: 50 });
  if (error) throw error;
  return list<Notice>(data);
}

export async function unreadCount(): Promise<number> {
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_unread_notifications', { p_limit: 1 });
  if (error) throw error;
  return Number(list<{ unread_total: number }>(data)[0]?.unread_total ?? 0);
}

export async function markRead(id: string): Promise<void> {
  const { error } = await supabase
    .schema('api')
    .rpc('mark_notification_read', { p_notification_id: id });
  if (error) throw error;
}
