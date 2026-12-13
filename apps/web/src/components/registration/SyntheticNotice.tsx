import { getTranslations } from 'next-intl/server';

/** Shown wherever personal details are typed while the registration rules are test rules. */
export async function SyntheticNotice() {
  const t = await getTranslations('registration');
  return (
    <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{t('synthetic')}</p>
  );
}
