import { getTranslations } from 'next-intl/server';

import { AuthCard } from '@/components/auth/AuthCard';
import { type Prefs, PreferencesForm } from '@/components/notify/PreferencesForm';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Notification preferences (Step 5.3): channels, quiet hours (Douala time), language, SMS consent. */
export default async function NotificationsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const state = await getAuthState();
  if (!state.signedIn)
    redirect({ href: '/sign-in?next=%2F' + locale + '%2Faccount%2Fnotifications', locale });
  const t = await getTranslations('notify');
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('my_notification_preferences');
  return (
    <AuthCard title={t('title')}>
      {error || !data ? (
        <p role="alert">{t('errors.tryAgain')}</p>
      ) : (
        <PreferencesForm prefs={data as Prefs} />
      )}
    </AuthCard>
  );
}
