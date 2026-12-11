import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { VerifyPanel } from '@/components/orders/VerifyPanel';
import { PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';

// A malformed escape (/verify/%E0) is just an unknown code, not an error page.
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Codes are not for search engines, and the code is not sent on to other sites.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** The address in the prescription QR code: the public check for one code (no account needed). */
export default async function VerifyCodePage({
  params,
}: {
  params: Promise<{ locale: string; code: string }>;
}) {
  const { code } = await params;
  await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  return (
    <>
      <PageHeader title={t('orders.verify.title')} intro={t('orders.verify.intro')} icon="shield" />
      <div className="mx-auto max-w-xl space-y-6 px-4 py-8">
        <VerifyPanel code={safeDecode(code).slice(0, 40)} />
        <Link
          href="/verify"
          className="inline-flex min-h-12 items-center font-semibold text-brand-700 underline"
        >
          {t('orders.verify.another')}
        </Link>
      </div>
    </>
  );
}
