import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { VerifyPanel } from '@/components/orders/VerifyPanel';
import { buttonClass } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam } from '@/i18n/params';

// Codes are not for search engines, and the code is not sent on to other sites.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** Public prescription check for pharmacists, without an account: type the code printed under the QR code. */
export default async function VerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  const raw = (await searchParams).code;
  const code = typeof raw === 'string' ? raw.slice(0, 40) : '';
  return (
    <>
      <PageHeader title={t('orders.verify.title')} intro={t('orders.verify.intro')} icon="shield" />
      <div className="mx-auto max-w-xl space-y-6 px-4 py-8">
        <form method="get" className="space-y-3">
          <label className="block">
            <span className="text-sm font-medium text-ink-900">{t('orders.verify.codeLabel')}</span>
            <input
              name="code"
              defaultValue={code}
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              className="mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-lg uppercase tracking-wider focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <span className="mt-1 block text-sm text-ink-600">{t('orders.verify.codeHint')}</span>
          </label>
          <button type="submit" className={buttonClass('primary')}>
            {t('orders.verify.check')}
          </button>
        </form>
        {code ? <VerifyPanel code={code} /> : null}
      </div>
    </>
  );
}
