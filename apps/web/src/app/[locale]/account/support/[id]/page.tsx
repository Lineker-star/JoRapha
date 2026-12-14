import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Thread } from '@/components/support/Thread';
import { PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { loadThread } from '@/lib/support/load';

/** One of my requests. The team opens the others from the admin area. */
export default async function MyRequestPage({
  params,
}: {
  params: LocaleParams['params'] & Promise<{ id: string }>;
}) {
  const locale = await resolveLocaleParam(params);
  const { id } = await params;
  if (!(await getAuthState()).signedIn)
    redirect({
      href: '/sign-in?next=' + encodeURIComponent(`/${locale}/account/support`),
      locale,
    });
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
  if (thread === 'not_allowed' || !thread.mine) notFound();
  return (
    <>
      <PageHeader title={thread.request.subject ?? t('subjectHidden')} icon="message" />
      <Thread thread={thread} staff={false} />
    </>
  );
}
