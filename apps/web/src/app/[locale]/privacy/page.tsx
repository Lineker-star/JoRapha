import { getTranslations } from 'next-intl/server';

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
    <article className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
      <p className="rounded-lg bg-amber-50 px-4 py-3 font-medium text-amber-900">
        {t('draft', { version })}
      </p>
      {SECTIONS.map((s) => (
        <section key={s} className="space-y-2">
          <h2 className="text-xl font-semibold">{t(`sections.${s}.title`)}</h2>
          <p>{t(`sections.${s}.text`)}</p>
        </section>
      ))}
    </article>
  );
}
