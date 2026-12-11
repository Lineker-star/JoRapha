import { getTranslations } from 'next-intl/server';

import { VerifyPanel } from '@/components/orders/VerifyPanel';
import { PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';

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
        <VerifyPanel code={decodeURIComponent(code).slice(0, 40)} />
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
