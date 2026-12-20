import { getFormatter, getTranslations } from 'next-intl/server';

import { MinimumVersionForm } from '@/components/appVersions/MinimumVersionForm';
import { PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { loadAppVersionPolicies } from '@/lib/appVersions/load';
import { requireArea } from '@/lib/auth/session';

/** Oldest phone-app versions still allowed to work (playbook 13.2), for platform admins. */
export default async function AppVersionsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('appVersions');
  const format = await getFormatter();
  const result = await loadAppVersionPolicies();

  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="phone" />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-5 lg:py-8">
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">{t('kept')}</p>
        {'error' in result ? (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t(`errors.${result.error}`)}
          </p>
        ) : (
          result.rows.map((row) => (
            <section
              key={row.app}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <h2 className="text-lg font-semibold text-ink-900">{t(`apps.${row.app}`)}</h2>
              <p className="text-sm text-ink-700">
                {t('current', {
                  version: row.minimum_version,
                  when: format.dateTime(new Date(row.updated_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }),
                })}
                {row.reason ? ` ${t('because', { reason: row.reason })}` : null}
              </p>
              <MinimumVersionForm app={row.app} current={row.minimum_version} />
            </section>
          ))
        )}
      </div>
    </>
  );
}
