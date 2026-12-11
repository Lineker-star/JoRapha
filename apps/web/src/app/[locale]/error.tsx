'use client';

import { useTranslations } from 'next-intl';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * Shown when a page fails to load (pages throw rather than show an empty list). The error itself is never shown
 * or sent anywhere: it may hold technical details.
 */
export default function LocaleError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations('common.error');
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-50 text-accent-700">
        <Icon name="alert" className="h-7 w-7" />
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-tight">{t('title')}</h1>
      <p className="mt-2 text-ink-600">{t('text')}</p>
      <button type="button" onClick={reset} className={`${buttonClass('primary')} mt-6`}>
        {t('retry')}
      </button>
    </div>
  );
}
