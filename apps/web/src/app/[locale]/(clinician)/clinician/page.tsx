import { getTranslations } from 'next-intl/server';

import { AreaHome } from '@/components/AreaHome';
import { DashboardTile } from '@/components/ui/DashboardTile';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

export default async function ClinicianAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  return (
    <AreaHome
      title={t('areas.clinician.title')}
      intro={t('dashboard.clinician.intro')}
      eyebrow={t('dashboard.greeting')}
      icon="stethoscope"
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
