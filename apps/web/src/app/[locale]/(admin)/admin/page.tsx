import { getTranslations } from 'next-intl/server';

import { AreaPlaceholder } from '@/components/AreaPlaceholder';
import { Notices } from '@/components/credentialing/Notices';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';

export default async function AdminAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const { roles } = await getAuthState();
  return (
    <>
      <Notices />
      {roles.includes('platform_admin') ? (
        <div className="mx-auto flex max-w-5xl flex-wrap gap-6 px-4 pt-8">
          <Link href="/admin/verification" className="font-medium text-brand-700 hover:underline">
            {t('credentialing.queue.title')}
          </Link>
          <Link href="/admin/directory" className="font-medium text-brand-700 hover:underline">
            {t('directoryAdmin.title')}
          </Link>
          <Link href="/admin/break-glass" className="font-medium text-brand-700 hover:underline">
            {t('breakGlass.title')}
          </Link>
          <Link href="/admin/test" className="font-medium text-brand-700 hover:underline">
            {t('testEnv.title')}
          </Link>
        </div>
      ) : null}
      {roles.includes('records_reviewer') ? (
        <div className="mx-auto flex max-w-5xl flex-wrap gap-6 px-4 pt-8">
          <Link href="/admin/records" className="font-medium text-brand-700 hover:underline">
            {t('records.title')}
          </Link>
        </div>
      ) : null}
      <AreaPlaceholder area="admin" />
    </>
  );
}
