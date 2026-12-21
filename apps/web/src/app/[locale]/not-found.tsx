import { getTranslations } from 'next-intl/server';

import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations('common');
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <EmptyState
        heading
        icon="search"
        title={t('notFound.title')}
        text={t('notFound.text')}
        action={
          <Link href="/" className={buttonClass('primary')}>
            {t('backHome')}
          </Link>
        }
      />
    </div>
  );
}
