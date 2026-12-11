import { getFormatter, getTranslations } from 'next-intl/server';

import { AppointmentCard } from '@/components/scheduling/AppointmentCard';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import {
  type AppointmentStatus,
  type Channel,
  doualaToday,
  groupByDay,
  TIME_ZONE,
} from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row {
  appointment_id: string;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  status: AppointmentStatus;
  practitioner_name: string | null;
  location_name: string | null;
}

/** All appointments at my facilities for 14 days. No patient names here: only the clinician sees who it is. */
export default async function FacilitySchedulePage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('scheduling');
  const format = await getFormatter();
  const facilities = await myAdminFacilities(userId ?? '');
  const supabase = await createSupabaseServerClient();
  const lists = await Promise.all(
    facilities.map((f) =>
      supabase
        .schema('api')
        .rpc('facility_schedule', { p_organization_id: f.id, p_from: doualaToday(), p_days: 14 }),
    ),
  );
  if (lists.some((l) => l.error)) throw new Error('could not read the schedule');

  return (
    <>
      <PageHeader
        title={t('facilitySchedule.title')}
        intro={t('facilitySchedule.intro')}
        icon="calendar"
      />
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        {facilities.length === 0 ? (
          <EmptyState icon="building" title={t('approvals.noFacility')} />
        ) : null}
        {facilities.map((f, i) => {
          const rows = lists[i]!.data as Row[];
          return (
            <section key={f.id} aria-labelledby={`s-${f.id}`} className="space-y-4">
              <h2 id={`s-${f.id}`} className="text-lg font-semibold">
                {f.name}
              </h2>
              {rows.length === 0 ? (
                <EmptyState icon="calendar" title={t('schedule.empty')} />
              ) : (
                groupByDay(rows).map(([day, list]) => (
                  <div key={day}>
                    <h3 className="text-sm font-semibold tracking-wide text-ink-600 uppercase">
                      {format.dateTime(new Date(list[0]!.starts_at), {
                        dateStyle: 'full',
                        timeZone: TIME_ZONE,
                      })}
                    </h3>
                    <ul className="mt-3 space-y-3">
                      {list.map((r) => (
                        <AppointmentCard
                          key={r.appointment_id}
                          startsAt={r.starts_at}
                          endsAt={r.ends_at}
                          status={r.status}
                          reasonCode={null}
                          channel={r.channel}
                          title={r.practitioner_name ?? t('book.clinician')}
                          lines={[r.location_name]}
                        />
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
