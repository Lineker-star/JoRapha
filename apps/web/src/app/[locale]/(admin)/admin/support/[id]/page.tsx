import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Thread } from '@/components/support/Thread';
import { PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { loadThread } from '@/lib/support/load';

/** One request, on the team's side. Opening it is recorded. */
export default async function StaffRequestPage({
  params,
}: {
  params: LocaleParams['params'] & Promise<{ id: string }>;
}) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin') && !roles.includes('platform_support'))
    redirect({ href: '/no-access', locale });
  const { id } = await params;
  const t = await getTranslations('support');
  const thread = await loadThread(id);
  if (thread === null)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
          {t('loadFailed')}
        </p>
      </div>
    );
  if (thread === 'not_allowed') notFound();
  // One's own request is answered by a colleague.
  if (thread.mine) redirect({ href: `/account/support/${id}`, locale });
  return (
    <>
      <PageHeader
        title={thread.request.subject ?? t('subjectHidden')}
        intro={t('staff.from', { name: thread.request.requester_name ?? t('noName') })}
        icon="message"
      />
      <Thread thread={thread} staff admin={roles.includes('platform_admin')} />
    </>
  );
}
