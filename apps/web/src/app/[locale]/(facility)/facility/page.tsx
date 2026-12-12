import { getTranslations } from 'next-intl/server';

import { AreaHome } from '@/components/AreaHome';
import { DashboardTile } from '@/components/ui/DashboardTile';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';

export default async function FacilityAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const { roles } = await getAuthState();
  const admin = roles.includes('facility_admin');
  const soon = t('dashboard.soon');
  return (
    <AreaHome
      title={t('areas.facility.title')}
      intro={t('dashboard.facility.intro')}
      eyebrow={t('dashboard.greeting')}
      icon="building"
    >
      {admin ? (
        <>
          <DashboardTile
            href="/facility/staff"
            icon="users"
            title={t('credentialing.staff.title')}
            text={t('dashboard.facility.staff.text')}
          />
          <DashboardTile
            href="/facility/approvals"
            icon="check"
            title={t('dashboard.facility.approvals.title')}
            text={t('dashboard.facility.approvals.text')}
          />
          <DashboardTile
            href="/facility/pharmacy"
            icon="heart"
            title={t('dashboard.facility.pharmacy.title')}
            text={t('dashboard.facility.pharmacy.text')}
          />
          <DashboardTile
            href="/facility/lab"
            icon="file"
            title={t('dashboard.facility.lab.title')}
            text={t('dashboard.facility.lab.text')}
          />
          <DashboardTile
            href="/facility/community"
            icon="users"
            title={t('dashboard.facility.community.title')}
            text={t('dashboard.facility.community.text')}
          />
          <DashboardTile
            href="/facility/referrals"
            icon="arrowRight"
            title={t('dashboard.facility.referrals.title')}
            text={t('dashboard.facility.referrals.text')}
          />
          <DashboardTile
            href="/facility/payments"
            icon="file"
            title={t('dashboard.facility.payments.title')}
            text={t('dashboard.facility.payments.text')}
          />
          <DashboardTile
            href="/facility/schedule"
            icon="calendar"
            title={t('dashboard.facility.schedule.title')}
            text={t('dashboard.facility.schedule.text')}
          />
          <DashboardTile
            icon="mapPin"
            title={t('dashboard.facility.directory.title')}
            text={t('dashboard.facility.directory.text')}
            soon={soon}
          />
        </>
      ) : (
        <p className="rounded-2xl border border-slate-200/80 bg-white shadow-card p-5 text-ink-600 sm:col-span-2 lg:col-span-3">
          {t('dashboard.facility.noRole')}
        </p>
      )}
    </AreaHome>
  );
}
