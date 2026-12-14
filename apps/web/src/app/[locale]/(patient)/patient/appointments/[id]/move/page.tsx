import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { BookingPanel, type SlotRow } from '@/components/scheduling/BookingPanel';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { myPatientChoices } from '@/lib/scheduling/load';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const rowsSchema = z.array(
  z.object({
    appointment_id: z.string(),
    starts_at: z.string(),
    status: z.string(),
    can_cancel: z.boolean(),
  }),
);

/** Choose another time with the same clinician. The current appointment stays until the new one is confirmed. */
export default async function MoveAppointmentPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const supabase = await createSupabaseServerClient();
  const choices = await myPatientChoices((await getAuthState()).userId ?? '');
  const lists = await Promise.all(
    choices.map(async (choice) => {
      const { data, error } = await supabase
        .schema('api')
        .rpc('my_appointments', choice.isSelf ? {} : { p_patient_id: choice.patientId });
      if (error) throw new Error('could not read the appointments');
      return rowsSchema.parse(data).map((row) => ({ ...row, choice }));
    }),
  );
  // Only an appointment of mine, or of someone I book for, confirmed and not started.
  const current = lists
    .flat()
    .find((r) => r.appointment_id === id && r.status === 'confirmed' && r.can_cancel);
  const slots = current
    ? await supabase.schema('api').rpc('reschedule_slots', { p_appointment_id: id })
    : null;
  // A failed read must never look like "no free time".
  if (slots?.error) throw new Error('could not read the slots');
  const rows = (slots?.data ?? []) as SlotRow[];

  return (
    <>
      <PageHeader
        title={t('move.title')}
        intro={t('move.intro')}
        icon="calendar"
        actions={
          <Link href="/patient/appointments" className={buttonClass('secondary')}>
            {t('appointments.title')}
          </Link>
        }
      />
      <div className="mx-auto max-w-6xl px-4 py-5 lg:py-8">
        {!current ? (
          <EmptyState
            icon="calendar"
            title={t('move.notPossible')}
            text={t('move.notPossibleText')}
          />
        ) : rows.length === 0 ? (
          <EmptyState icon="calendar" title={t('move.noTimes')} text={t('move.noTimesText')} />
        ) : (
          <BookingPanel
            slots={rows}
            bookFor={[
              {
                patientId: current.choice.patientId,
                label: current.choice.isSelf ? t('book.myself') : (current.choice.name ?? ''),
              },
            ]}
            moves={{ appointmentId: id, startsAt: current.starts_at }}
          />
        )}
      </div>
    </>
  );
}
