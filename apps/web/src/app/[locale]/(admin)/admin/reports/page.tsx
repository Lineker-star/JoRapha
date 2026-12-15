import { getTranslations } from 'next-intl/server';

import { ActivityReport } from '@/components/reports/ActivityReport';
import { ReportFilters } from '@/components/reports/ReportFilters';
import { PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { readFacility, readPeriod } from '@/lib/reports/activity';
import { loadActivityReport } from '@/lib/reports/load';

/** Activity across the platform or in one facility, for platform admins with two-step sign-in (PRD-ID-014, BO-07). */
export default async function AdminReportsPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('reports');
  const query = await searchParams;
  const org = readFacility(query);
  const result = await loadActivityReport(org, readPeriod(query));
  const report = 'data' in result ? result.data : null;

  return (
    <>
      <PageHeader title={t('title')} intro={t('introPlatform')} icon="chart" />
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 lg:py-8">
        <ReportFilters
          facilities={report?.facilities ?? []}
          selected={org}
          from={report?.from ?? ''}
          to={report?.to ?? ''}
          allowAll
        />
        {'error' in result ? (
          // A failed read must never look like a quiet month.
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t(`errors.${result.error}`)}
          </p>
        ) : null}
        {report ? (
          <>
            <h2 className="text-xl font-semibold text-ink-900">
              {report.organization?.name ?? t('wholePlatform')}
            </h2>
            <ActivityReport report={report} />
          </>
        ) : null}
      </div>
    </>
  );
}
