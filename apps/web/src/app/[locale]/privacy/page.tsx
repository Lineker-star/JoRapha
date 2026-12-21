import { getTranslations } from 'next-intl/server';

import { InfoPage } from '@/components/site/InfoPage';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const SECTIONS = ['role', 'limits', 'data', 'fees', 'rights'] as const;

/**
 * Privacy notice. Every text is a placeholder FOR LEGAL REVIEW: counsel writes the approved version, whose number
 * then goes into patient.registration_policy (and only then can registration open on a hosted project).
 */
export default async function PrivacyPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('privacy');
  const supabase = await createSupabaseServerClient();
  // Readable when signed in; the notice itself is public.
  const { data } = await supabase
    .schema('patient')
    .from('registration_policy')
    .select('privacy_notice_version')
    .maybeSingle();
  const version = data?.privacy_notice_version ?? t('noVersion');

  return (
    <InfoPage
      icon="shield"
      title={t('title')}
      contentsLabel={(await getTranslations('info'))('onThisPage')}
      notice={
        <p className="rounded-2xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
          {t('draft', { version })}
        </p>
      }
      sections={SECTIONS.map((s) => ({
        id: s,
        title: t(`sections.${s}.title`),
        text: t(`sections.${s}.text`),
      }))}
    />
  );
}
