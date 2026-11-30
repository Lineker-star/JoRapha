import { getTranslations } from 'next-intl/server';

import { AreaPlaceholder } from '@/components/AreaPlaceholder';
import { Notices } from '@/components/credentialing/Notices';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

export default async function ClinicianAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('credentialing');
  return (
    <>
      <Notices />
      <div className="mx-auto max-w-5xl px-4 pt-8">
        <Link href="/apply" className="font-medium text-brand-700 hover:underline">
          {t('apply.mine')}
        </Link>
      </div>
      <AreaPlaceholder area="clinician" />
    </>
  );
}
