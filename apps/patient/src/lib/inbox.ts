import { type Appointment, type Caregiver, peopleHelped } from './appointments';
import { supabase } from './supabase';

export interface Notice {
  id: string;
  template_code: string;
  about_date: string;
  read_at: string | null;
}

/** Throws when anything could not be read: a missing visit must never look like "no visit". */
export async function loadAppointments(): Promise<Appointment[]> {
  const api = supabase.schema('api');
  const links = await api.rpc('my_care_links');
  if (links.error) throw links.error;
  const people = peopleHelped(
    (links.data as { as_caregiver?: Caregiver[] } | null)?.as_caregiver ?? [],
  );
  const answers = await Promise.all([
    api.rpc('my_appointments', {}),
    ...people.map((id) => api.rpc('my_appointments', { p_patient_id: id })),
  ]);
  return answers.flatMap((answer, i) => {
    if (answer.error) throw answer.error;
    return ((answer.data ?? []) as Omit<Appointment, 'mine'>[]).map((a) => ({
      ...a,
      mine: i === 0,
    }));
  });
}

export async function loadNotices(): Promise<Notice[]> {
  const { data, error } = await supabase.schema('api').rpc('my_notifications', { p_limit: 50 });
  if (error) throw error;
  return (data ?? []) as Notice[];
}

export async function unreadCount(): Promise<number> {
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_unread_notifications', { p_limit: 1 });
  if (error) throw error;
  return Number((data as { unread_total: number }[] | null)?.[0]?.unread_total ?? 0);
}

export async function markRead(id: string): Promise<void> {
  const { error } = await supabase
    .schema('api')
    .rpc('mark_notification_read', { p_notification_id: id });
  if (error) throw error;
}
