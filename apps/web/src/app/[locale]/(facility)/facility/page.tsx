import { getTranslations } from 'next-intl/server';

import { AreaPlaceholder } from '@/components/AreaPlaceholder';
import { Notices } from '@/components/credentialing/Notices';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';

export default async function FacilityAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('credentialing');
  const { roles } = await getAuthState();
  return (
    <>
      <Notices />
      {roles.includes('facility_admin') ? (
        <div className="mx-auto max-w-5xl px-4 pt-8">
          <Link href="/facility/staff" className="font-medium text-brand-700 hover:underline">
            {t('staff.title')}
          </Link>
        </div>
      ) : null}
      <AreaPlaceholder area="facility" />
    </>
  );
}
