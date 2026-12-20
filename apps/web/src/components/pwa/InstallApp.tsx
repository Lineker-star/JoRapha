'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

import { useInstalled, useInstallPrompt, usePlatform } from './installPrompt';

const tile =
  'inline-flex min-h-14 items-center gap-3 rounded-2xl border border-brand-200 bg-white px-4 py-2 text-left text-brand-950 shadow-card transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lift';

/**
 * Get the app, from the top of the landing page. A phone sees its own choice only; a computer sees both. Android: the
 * browser's one-tap install when offered, and the test .apk. iPhone: there is no App Store version, so the steps to
 * add JoRapha to the home screen.
 */
export function InstallApp({ apk }: { apk: string | null }) {
  const t = useTranslations('pwa.get');
  const platform = usePlatform();
  const install = useInstallPrompt();
  const installed = useInstalled();
  const steps = useRef<HTMLDialogElement>(null);
  if (installed) return null;

  return (
    <div>
      <p className="text-sm font-semibold text-brand-900">{t('title')}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {install ? (
          <button type="button" onClick={install} className={tile}>
            <Icon name="phone" className="h-6 w-6 text-brand-700" />
            <span>
              <span className="block font-semibold">{t('now')}</span>
              <span className="block text-xs text-ink-600">{t('nowText')}</span>
            </span>
          </button>
        ) : null}
        {apk && platform !== 'ios' ? (
          <a href={apk} className={tile}>
            <Icon name="download" className="h-6 w-6 text-brand-700" />
            <span>
              <span className="block font-semibold">{t('android')}</span>
              <span className="block text-xs text-ink-600">{t('androidText')}</span>
            </span>
          </a>
        ) : null}
        {platform !== 'android' ? (
          <button type="button" onClick={() => steps.current?.showModal()} className={tile}>
            <Icon name="share" className="h-6 w-6 text-brand-700" />
            <span>
              <span className="block font-semibold">{t('iphone')}</span>
              <span className="block text-xs text-ink-600">{t('iphoneText')}</span>
            </span>
          </button>
        ) : null}
      </div>
      <Link
        href="/install"
        className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
      >
        {t('allSteps')}
        <Icon name="arrowRight" className="h-4 w-4" />
      </Link>

      <dialog
        ref={steps}
        aria-labelledby="iphone-steps"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="sheet m-0 mx-auto mt-auto w-full max-w-lg rounded-t-3xl bg-white p-0 text-ink-900 shadow-lift sm:my-auto sm:rounded-3xl"
      >
        <div className="p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <h2 id="iphone-steps" className="text-2xl font-semibold text-brand-950">
            {t('stepsTitle')}
          </h2>
          <ol className="mt-4 space-y-3">
            {(['step1', 'step2', 'step3'] as const).map((s, i) => (
              <li key={s} className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-200 font-semibold text-brand-950">
                  {i + 1}
                </span>
                <span className="pt-1">{t(s)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 rounded-xl bg-brand-50 p-3 text-sm text-ink-700">{t('noStore')}</p>
          <button
            type="button"
            onClick={() => steps.current?.close()}
            className={buttonClass('primary', 'mt-5 w-full')}
          >
            {t('close')}
          </button>
        </div>
      </dialog>
    </div>
  );
}
