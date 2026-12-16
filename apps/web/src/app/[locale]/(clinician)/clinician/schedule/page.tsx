import { getFormatter, getTranslations } from 'next-intl/server';

import { AppointmentCard } from '@/components/scheduling/AppointmentCard';
import { StepButtons } from '@/components/scheduling/StepButtons';
import { RemoteLinks } from '@/components/teleconsult/RemoteLinks';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import {
  type AppointmentStatus,
  type Channel,
  clinicianActions,
  doualaToday,
  groupByDay,
  holdExpired,
  movesSchema,
  type ReasonCode,
  TIME_ZONE,
} from '@/lib/scheduling/rules';
import { patientIdentityLine, type PatientIdentityRow } from '@/lib/scheduling/identity';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row extends PatientIdentityRow {
  appointment_id: string;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  status: AppointmentStatus;
  reason_code: ReasonCode | null;
  hold_expires_at: string;
  patient_name: string | null;
  organization_name: string;
  location_name: string | null;
  encounter_id: string | null;
  /** Only for confirmed and later visits (0049); null for a request. */
  booked_by_caregiver?: boolean | null;
}

/** The clinician's appointments for the next 28 days (Cameroon time), with the next step for each one. */
export default async function ClinicianSchedulePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('clinician_appointments', { p_from: doualaToday(), p_days: 28 });
  // A failed read must never look like an empty schedule.
  if (error) throw new Error('could not read the schedule');
  const rows = data as Row[];
  // Two identifiers besides the name, to confirm the right patient (0048).
  const identities = new Map(
    await Promise.all(
      rows.map(async (r) => [r.appointment_id, await patientIdentityLine(r)] as const),
    ),
  );
  const pending = rows.filter((r) => r.status === 'requested').length;
  const read = await supabase.schema('api').rpc('clinician_reschedules');
  const moved = movesSchema.safeParse(read.data);
  const movesFailed = Boolean(read.error) || !moved.success;
  const moves = new Map((moved.success ? moved.data : []).map((m) => [m.appointment_id, m]));

  return (
    <>
      <PageHeader
        image="/images/photos/video-clinician.webp"
        title={t('schedule.title')}
        intro={t('schedule.intro')}
        icon="calendar"
        actions={
          <Link href="/clinician/availability" className={buttonClass('secondary')}>
            {t('availability.title')}
          </Link>
        }
      />
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        {movesFailed ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
            {t('move.unknownClinician')}
          </p>
        ) : null}
        {pending > 0 ? (
          <p className="rounded-xl bg-amber-50 px-4 py-3 font-medium text-amber-900" role="status">
            {t('schedule.pending', { count: pending })}
          </p>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState icon="calendar" title={t('schedule.empty')} text={t('schedule.emptyText')} />
        ) : (
          groupByDay(rows).map(([day, list]) => (
            <section key={day}>
              <h2 className="text-sm font-semibold tracking-wide text-ink-600 uppercase">
                {format.dateTime(new Date(list[0]!.starts_at), {
                  dateStyle: 'full',
                  timeZone: TIME_ZONE,
                })}
              </h2>
              <ul className="mt-3 space-y-3">
                {list.map((r) => {
                  const steps = clinicianActions({
                    status: r.status,
                    channel: r.channel,
                    startsAt: r.starts_at,
                    endsAt: r.ends_at,
                    holdExpiresAt: r.hold_expires_at,
                  });
                  const expired = holdExpired(r.status, r.hold_expires_at);
                  return (
                    <AppointmentCard
                      key={r.appointment_id}
                      startsAt={r.starts_at}
                      endsAt={r.ends_at}
                      status={r.status}
                      reasonCode={expired ? 'not_answered' : r.reason_code}
                      channel={r.channel}
                      title={r.patient_name ?? t('schedule.patient')}
                      lines={[
                        identities.get(r.appointment_id) ?? null,
                        r.booked_by_caregiver ? t('schedule.bookedByCaregiver') : null,
                        [r.organization_name, r.location_name].filter(Boolean).join(' · '),
                        r.status === 'requested' && !expired
                          ? t('schedule.answerBy', {
                              time: format.dateTime(new Date(r.hold_expires_at), {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                                timeZone: TIME_ZONE,
                              }),
                            })
                          : null,
                        r.status === 'requested' &&
                        moves.get(r.appointment_id)?.replaced_status === 'confirmed' &&
                        // Once it has started, the earlier visit is no longer cancelled by the answer.
                        new Date(moves.get(r.appointment_id)!.replaced_starts_at) > new Date()
                          ? t('move.replacesClinician', {
                              when: format.dateTime(
                                new Date(moves.get(r.appointment_id)!.replaced_starts_at),
                                { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE },
                              ),
                            })
                          : null,
                      ]}
                    >
                      {steps.length > 0 ? (
                        <StepButtons appointmentId={r.appointment_id} steps={steps} />
                      ) : null}
                      <RemoteLinks
                        base="/clinician/schedule"
                        appointmentId={r.appointment_id}
                        channel={r.channel}
                        status={r.status}
                        startsAt={r.starts_at}
                        endsAt={r.ends_at}
                      />
                      {r.encounter_id ? (
                        <Link
                          href={`/clinician/consultations/${r.encounter_id}`}
                          className={`${buttonClass('primary')} mt-3`}
                        >
                          {tc('consultation.open')}
                        </Link>
                      ) : null}
                    </AppointmentCard>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}
