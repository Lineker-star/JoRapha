import { getTranslations } from 'next-intl/server';

import { InfoPage } from '@/components/site/InfoPage';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

const TERMS_SECTIONS = [
  'service',
  'accounts',
  'care',
  'fees',
  'conduct',
  'data',
  'changes',
] as const;

/**
 * Terms of use. Every text is a placeholder FOR LEGAL REVIEW: counsel writes the approved version. Nothing here is
 * accepted by users yet; sign-up does not refer to these terms.
 */
export default async function TermsPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('info.terms');

  return (
    <InfoPage
      icon="file"
      title={t('title')}
      contentsLabel={(await getTranslations('info'))('onThisPage')}
      notice={
        <p className="rounded-2xl bg-amber-50 px-4 py-3 font-medium text-amber-900">{t('draft')}</p>
      }
      sections={TERMS_SECTIONS.map((k) => ({
        id: k,
        title: t(`sections.${k}.title`),
        text: t(`sections.${k}.text`),
      }))}
    />
  );
}
