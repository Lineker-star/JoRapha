import { getTranslations } from 'next-intl/server';

import { AreaHome } from '@/components/AreaHome';
import { DashboardTile } from '@/components/ui/DashboardTile';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { Link } from '@/i18n/navigation';
import { getAuthState } from '@/lib/auth/session';
import { loadOverview } from '@/lib/support/load';

export default async function AdminAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const { roles } = await getAuthState();
  const platform = roles.includes('platform_admin');
  const records = roles.includes('records_reviewer');
  const team = platform || roles.includes('platform_support');
  const overview = team ? await loadOverview() : null;
  return (
    <AreaHome
      title={t('areas.admin.title')}
      intro={t('dashboard.admin.intro')}
      eyebrow={t('dashboard.greeting')}
      icon="settings"
      tools={t('staffHome.tools')}
    >
      {team && overview === null ? (
        <p
          role="alert"
          className="rounded-2xl bg-amber-50 p-4 text-amber-900 sm:col-span-2 lg:col-span-3"
        >
          {t('support.overviewFailed')}
        </p>
      ) : null}
      {overview && overview.serious_incidents > 0 ? (
        <Link
          href="/admin/incidents"
          className="flex min-h-12 items-center rounded-2xl border border-red-200 bg-red-50 p-4 font-semibold text-red-900 sm:col-span-2 lg:col-span-3"
        >
          {t('support.incident.serious', { count: overview.serious_incidents })}
        </Link>
      ) : null}
      {team ? (
        <>
          <DashboardTile
            href="/admin/support"
            icon="message"
            title={t('support.staff.title')}
            text={
              overview
                ? t('support.staff.count', { count: overview.to_answer })
                : t('support.staff.tile')
            }
          />
          <DashboardTile
            href="/admin/incidents"
            icon="alert"
            title={t('support.incident.title')}
            text={t('support.incident.tile')}
          />
        </>
      ) : null}
      {platform ? (
        <>
          <DashboardTile
            href="/admin/verification"
            icon="badgeCheck"
            title={t('credentialing.queue.title')}
            text={t('dashboard.admin.verification.text')}
          />
          <DashboardTile
            href="/admin/directory"
            icon="mapPin"
            title={t('directoryAdmin.title')}
            text={t('dashboard.admin.directory.text')}
          />
          <DashboardTile
            href="/admin/audit"
            icon="history"
            title={t('dashboard.admin.audit.title')}
            text={t('dashboard.admin.audit.text')}
          />
          <DashboardTile
            href="/admin/reports"
            icon="chart"
            title={t('dashboard.admin.reports.title')}
            text={t('dashboard.admin.reports.text')}
          />
          <DashboardTile
            href="/admin/places"
            icon="building"
            title={t('dashboard.admin.places.title')}
            text={t('dashboard.admin.places.text')}
          />
          <DashboardTile
            href="/admin/break-glass"
            icon="alert"
            title={t('breakGlass.title')}
            text={t('dashboard.admin.breakGlass.text')}
          />
          <DashboardTile
            href="/admin/visit-content"
            icon="clipboard"
            title={t('dashboard.admin.visitContent.title')}
            text={t('dashboard.admin.visitContent.text')}
          />
          <DashboardTile
            href="/admin/content"
            icon="globe"
            title={t('content.admin.title')}
            text={t('content.admin.tile')}
          />
          <DashboardTile
            href="/admin/assistant"
            icon="message"
            title={t('assistant.control.title')}
            text={t('assistant.control.tile')}
          />
          <DashboardTile
            href="/admin/billing"
            icon="file"
            title={t('dashboard.admin.billing.title')}
            text={t('dashboard.admin.billing.text')}
          />
          <DashboardTile
            href="/admin/app-versions"
            icon="phone"
            title={t('appVersions.title')}
            text={t('appVersions.tile')}
          />
          <DashboardTile
            href="/admin/test"
            icon="settings"
            title={t('testEnv.title')}
            text={t('dashboard.admin.test.text')}
          />
        </>
      ) : null}
      {records ? (
        <DashboardTile
          href="/admin/records"
          icon="file"
          title={t('records.title')}
          text={t('dashboard.admin.records.text')}
        />
      ) : null}
      {team || records ? null : (
        <p className="rounded-2xl border border-slate-200/80 bg-white shadow-card p-5 text-ink-600 sm:col-span-2 lg:col-span-3">
          {t('dashboard.admin.noRole')}
        </p>
      )}
    </AreaHome>
  );
}
