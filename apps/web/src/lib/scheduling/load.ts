import 'server-only';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

const linksSchema = z.object({
  as_caregiver: z.array(
    z.object({
      patient_id: z.string().nullable(),
      effective: z.boolean(),
      scopes: z.array(z.string()),
      name: z.string().nullable(),
    }),
  ),
});

export interface PatientChoice {
  patientId: string;
  /** The signed-in person's own record (shown as "Myself"). */
  isSelf: boolean;
  name: string | null;
  canBook: boolean;
  canView: boolean;
}

/**
 * The records the signed-in person may book for or follow: their own patient record, then the people they are an
 * effective caregiver of. The database checks every call again; this list only fills the screens.
 * withNotified: also the people whose notices the caregiver receives without any other right, because a notice can
 * lead to a page about them.
 */
export async function myPatientChoices(
  userId: string,
  { withNotified = false } = {},
): Promise<PatientChoice[]> {
  const supabase = await createSupabaseServerClient();
  const person = await supabase
    .schema('identity')
    .from('person')
    .select('id')
    .eq('user_account_id', userId)
    .maybeSingle();
  if (person.error) throw new Error('could not read the record');
  const choices: PatientChoice[] = [];
  if (person.data) {
    const own = await supabase
      .schema('patient')
      .from('patient')
      .select('id')
      .eq('person_id', person.data.id)
      .eq('status', 'active')
      .maybeSingle();
    if (own.error) throw new Error('could not read the record');
    if (own.data)
      choices.push({
        patientId: own.data.id,
        isSelf: true,
        name: null,
        canBook: true,
        canView: true,
      });
  }
  const links = await supabase.schema('api').rpc('my_care_links');
  if (links.error) throw new Error('could not read the record');
  const parsed = linksSchema.safeParse(links.data);
  if (!parsed.success) throw new Error('could not read the record');
  for (const link of parsed.data.as_caregiver) {
    if (!link.effective || !link.patient_id) continue;
    const canBook = link.scopes.includes('book_appointments');
    const canView = link.scopes.includes('view_record');
    const notified = withNotified && link.scopes.includes('receive_notifications');
    if (!canBook && !canView && !notified) continue;
    if (choices.some((c) => c.patientId === link.patient_id)) continue;
    choices.push({ patientId: link.patient_id, isSelf: false, name: link.name, canBook, canView });
  }
  return choices;
}
