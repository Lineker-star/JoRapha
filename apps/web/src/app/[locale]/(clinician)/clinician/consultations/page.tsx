import { getFormatter, getTranslations } from 'next-intl/server';

import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import {
  type AppointmentStatus,
  type Channel,
  doualaToday,
  TIME_ZONE,
} from '@/lib/scheduling/rules';
import { patientIdentityLine, type PatientIdentityRow } from '@/lib/scheduling/identity';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row extends PatientIdentityRow {
  appointment_id: string;
  starts_at: string;
  channel: Channel;
  status: AppointmentStatus;
  patient_name: string | null;
  organization_name: string;
  encounter_id: string | null;
}

/** Consultations the clinician has started: the one in progress first, then those of the last day (late notes). */
export default async function ConsultationsPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  const ts = await getTranslations('scheduling');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const yesterday = doualaToday(new Date(new Date().getTime() - 86_400_000));
  const { data, error } = await supabase
    .schema('api')
    .rpc('clinician_appointments', { p_from: yesterday, p_days: 2 });
  if (error) throw new Error('could not read the consultations');
  const rows = (data as Row[])
    .filter((r) => r.encounter_id)
    .sort((a, b) =>
      a.status === b.status
        ? b.starts_at.localeCompare(a.starts_at)
        : a.status === 'in_progress'
          ? -1
          : b.status === 'in_progress'
            ? 1
            : 0,
    );

  const identities = new Map(
    await Promise.all(
      rows.map(async (r) => [r.appointment_id, await patientIdentityLine(r)] as const),
    ),
  );

  return (
    <>
      <PageHeader title={t('list.title')} intro={t('list.intro')} icon="stethoscope" />
      <div className="mx-auto max-w-4xl px-4 py-8">
        {rows.length === 0 ? (
          <EmptyState icon="stethoscope" title={t('list.empty')} text={t('list.emptyText')} />
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.appointment_id}>
                <Card as="div" className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink-900">
                      {r.patient_name ?? ts('schedule.patient')}
                    </p>
                    {identities.get(r.appointment_id) ? (
                      <p className="text-sm text-ink-700">{identities.get(r.appointment_id)}</p>
                    ) : null}
                    <p className="text-sm text-ink-600">
                      {format.dateTime(new Date(r.starts_at), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: TIME_ZONE,
                      })}
                      {' · '}
                      {ts(`channel.${r.channel}`)}
                      {' · '}
                      {r.organization_name}
                    </p>
                    <p className="mt-1">
                      <Badge tone={r.status === 'in_progress' ? 'brand' : 'neutral'}>
                        {ts(`status.${r.status}`)}
                      </Badge>
                    </p>
                  </div>
                  <Link
                    href={`/clinician/consultations/${r.encounter_id}`}
                    className={buttonClass('primary')}
                  >
                    {t('consultation.open')}
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
