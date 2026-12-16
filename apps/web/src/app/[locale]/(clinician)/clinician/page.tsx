import { getTranslations } from 'next-intl/server';

import { AreaHome } from '@/components/AreaHome';
import { type DayRow, DayOverview } from '@/components/scheduling/DayOverview';
import { DashboardTile } from '@/components/ui/DashboardTile';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { patientIdentityLine, type PatientIdentityRow } from '@/lib/scheduling/identity';
import { doualaToday } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export default async function ClinicianAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const supabase = await createSupabaseServerClient();
  const schedule = await supabase
    .schema('api')
    .rpc('clinician_appointments', { p_from: doualaToday(), p_days: 28 });
  const rows = schedule.error
    ? null
    : await Promise.all(
        (schedule.data as (DayRow & PatientIdentityRow & { patient_name: string | null })[]).map(
          async (r) => ({ ...r, who: r.patient_name, identity: await patientIdentityLine(r) }),
        ),
      );
  return (
    <AreaHome
      image="/images/photos/stethoscope.webp"
      title={t('areas.clinician.title')}
      intro={t('dashboard.clinician.intro')}
      eyebrow={t('dashboard.greeting')}
      icon="stethoscope"
      tools={t('staffHome.tools')}
      overview={<DayOverview rows={rows} href="/clinician/schedule" />}
    >
      <DashboardTile
        href="/apply"
        icon="badgeCheck"
        title={t('dashboard.clinician.application.title')}
        text={t('dashboard.clinician.application.text')}
      />
      <DashboardTile
        href="/clinician/schedule"
        icon="calendar"
        title={t('dashboard.clinician.schedule.title')}
        text={t('dashboard.clinician.schedule.text')}
      />
      <DashboardTile
        href="/clinician/queue"
        icon="users"
        title={t('dashboard.clinician.queue.title')}
        text={t('dashboard.clinician.queue.text')}
      />
      <DashboardTile
        href="/clinician/availability"
        icon="clock"
        title={t('dashboard.clinician.availability.title')}
        text={t('dashboard.clinician.availability.text')}
      />
      <DashboardTile
        href="/clinician/consultations"
        icon="file"
        title={t('dashboard.clinician.consult.title')}
        text={t('dashboard.clinician.consult.text')}
      />
      <DashboardTile
        href="/clinician/follow-ups"
        icon="clipboard"
        title={t('followUp.worklist.title')}
        text={t('followUp.worklist.tile')}
      />
      <DashboardTile
        href="/clinician/referrals"
        icon="arrowRight"
        title={t('dashboard.clinician.referrals.title')}
        text={t('dashboard.clinician.referrals.text')}
      />
      <DashboardTile
        href="/clinician/content"
        icon="check"
        title={t('content.review.title')}
        text={t('content.review.tile')}
      />
      <DashboardTile
        href="/clinician/assistant"
        icon="message"
        title={t('assistant.control.title')}
        text={t('assistant.control.tile')}
      />
    </AreaHome>
  );
}
