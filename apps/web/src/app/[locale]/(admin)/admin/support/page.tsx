import { getFormatter, getTranslations } from 'next-intl/server';

import { RequestList } from '@/components/support/RequestList';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { loadQueue } from '@/lib/support/load';
import { REQUEST_STATUSES } from '@/lib/support/rules';

/** Requests of users, the longest waiting first. Complaints reach platform administrators only. */
export default async function SupportQueuePage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ status?: string | string[] }> }) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin') && !roles.includes('platform_support'))
    redirect({ href: '/no-access', locale });
  const asked = (await searchParams).status;
  const status = REQUEST_STATUSES.find((s) => s === asked) ?? 'open';
  const t = await getTranslations('support');
  const format = await getFormatter();
  const queue = await loadQueue(status);
  return (
    <>
      <PageHeader title={t('staff.title')} intro={t('staff.intro')} icon="message" />
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 lg:py-8">
        <nav aria-label={t('staff.filter')} className="flex gap-2 overflow-x-auto">
          {REQUEST_STATUSES.map((s) => (
            <Link
              key={s}
              href={`/admin/support?status=${s}`}
              aria-current={s === status ? 'page' : undefined}
              className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold ${
                s === status
                  ? 'bg-brand-400 text-brand-950'
                  : 'border border-slate-300 bg-white text-ink-900'
              }`}
            >
              {t(`staffStatus.${s}`)}
              {queue ? <span>{queue.counts[s]}</span> : null}
            </Link>
          ))}
        </nav>
        {queue === null ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
            {t('loadFailed')}
          </p>
        ) : (
          <>
            {queue.requests.length === 0 ? (
              <EmptyState icon="check" title={t('staff.empty')} />
            ) : (
              <RequestList requests={queue.requests} base="/admin/support" staff />
            )}
            <p className="text-sm text-ink-600">
              {t('staff.asOf', {
                time: format.dateTime(new Date(queue.as_of), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: TIME_ZONE,
                }),
              })}
              {queue.counts[status] > queue.requests.length ? ` ${t('staff.more')}` : ''}
            </p>
          </>
        )}
      </div>
    </>
  );
}
