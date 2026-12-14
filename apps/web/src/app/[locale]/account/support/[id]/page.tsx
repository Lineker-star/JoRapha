import { notFound } from 'next/navigation';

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
  const thread = await loadThread(id);
  if (!thread?.mine) notFound();
  return (
    <>
      <PageHeader title={thread.request.subject} icon="message" />
      <Thread thread={thread} staff={false} />
    </>
  );
}
