import { getTranslations } from 'next-intl/server';

import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

export default async function NoAccessPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <EmptyState
        heading
        icon="lock"
        title={t('auth.noAccess.title')}
        text={t('auth.noAccess.body')}
        action={
          <Link href="/" className={buttonClass('primary')}>
            {t('common.backHome')}
          </Link>
        }
      />
    </div>
  );
}
