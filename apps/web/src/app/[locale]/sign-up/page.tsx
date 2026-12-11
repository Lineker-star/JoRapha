import { getTranslations } from 'next-intl/server';

import { AuthCard } from '@/components/auth/AuthCard';
import { SignUpForms } from '@/components/auth/SignInForms';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/**
 * "Create an account". Supabase creates the account when the e-mail link or phone code is confirmed, so this page
 * uses the same requests as sign-in with sign-up wording, then sends the person to the patient area to register.
 */
export default async function SignUpPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations('auth');
  return (
    <AuthCard title={t('signUp.title')}>
      <SignUpForms locale={locale} next={`/${locale}/patient`} />
    </AuthCard>
  );
}
