import { getTranslations } from 'next-intl/server';

import { ActivityReport } from '@/components/reports/ActivityReport';
import { ReportFilters } from '@/components/reports/ReportFilters';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { readFacility, readPeriod } from '@/lib/reports/activity';
import { loadActivityReport } from '@/lib/reports/load';
import { myAdminFacilities } from '@/lib/scheduling/facilities';

/** Activity of the facility, for its admins with two-step sign-in (PRD-ID-014 operational dashboards). */
export default async function FacilityReportsPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('reports');
  const facilities = await myAdminFacilities(userId ?? '');
  const query = await searchParams;
  const asked = readFacility(query);
  const org = facilities.find((f) => f.id === asked)?.id ?? facilities[0]?.id ?? null;
  const result = org ? await loadActivityReport(org, readPeriod(query)) : null;
  const report = result && 'data' in result ? result.data : null;

  return (
    <>
      <PageHeader title={t('title')} intro={t('introFacility')} icon="chart" />
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 lg:py-8">
        {org === null ? (
          <EmptyState icon="building" title={t('noFacility')} />
        ) : (
          <ReportFilters
            facilities={facilities}
            selected={org}
            from={report?.from ?? ''}
            to={report?.to ?? ''}
            allowAll={false}
          />
        )}
        {result && 'error' in result ? (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t(`errors.${result.error}`)}
          </p>
        ) : null}
        {report ? (
          <>
            <h2 className="text-xl font-semibold text-ink-900">{report.organization?.name}</h2>
            <ActivityReport report={report} />
          </>
        ) : null}
      </div>
    </>
  );
}
