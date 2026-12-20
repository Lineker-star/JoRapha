import { getFormatter, getTranslations } from 'next-intl/server';

import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { buttonClass } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { SettingsGroup, SettingsIcon, SettingsLink } from '@/components/ui/Settings';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { revokeMyDevice, signOut, signOutEverywhere } from '@/lib/auth/actions';
import { getAuthState } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface DeviceRow {
  id: string;
  app: string;
  platform: string;
  app_version: string | null;
  trust_status: 'active' | 'revoked';
  last_sync_at: string | null;
}

/** My account: my registered devices (revocable), sign out, sign out everywhere (Step 2.1). */
export default async function AccountPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { failed, done } = await searchParams;
  const locale = await resolveLocaleParam(params);
  const state = await getAuthState();
  if (!state.signedIn || !state.userId)
    redirect({ href: '/sign-in?next=' + encodeURIComponent(`/${locale}/account`), locale });

  const supabase = await createSupabaseServerClient();
  // RLS lets admins read every device; this page shows only my own.
  const { data, error: devicesError } = await supabase
    .schema('identity')
    .from('device_registration')
    .select('id, app, platform, app_version, trust_status, last_sync_at')
    .eq('user_account_id', state.userId ?? '')
    .order('created_at', { ascending: false });
  const devices = (data ?? []) as DeviceRow[];
  const t = await getTranslations('auth.account');
  const tc = await getTranslations('common');
  const ts = await getTranslations('support');
  const format = await getFormatter();

  return (
    <>
      <PageHeader title={t('title')} icon="lock" />
      <div className="mx-auto max-w-3xl space-y-7 px-4 py-5">
        <SettingsGroup>
          <SettingsLink
            href="/account/password"
            icon="lock"
            title={t('password')}
            text={t('setPassword')}
          />
          <SettingsLink
            href="/account/notifications"
            icon="bell"
            title={t('notifications')}
            text={t('notificationsIntro')}
          />
          <SettingsLink
            href="/account/support"
            icon="message"
            title={ts('title')}
            text={ts('intro')}
          />
          <li className="flex min-h-16 items-center gap-3 px-4 py-2">
            <SettingsIcon name="globe" />
            <span className="flex-1 font-medium">{tc('language')}</span>
            <LocaleSwitcher />
          </li>
        </SettingsGroup>

        <section aria-labelledby="devices">
          <SectionTitle id="devices" title={t('devices')} />
          <p className="mt-1 text-sm text-ink-600">{t('devicesIntro')}</p>
          {failed === 'revoke' ? (
            <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-4 font-semibold text-red-800">
              {t('revokeFailed')}
            </p>
          ) : done === 'revoke' ? (
            <p role="status" className="mt-3 rounded-2xl bg-brand-50 p-4 text-brand-900">
              {t('revokeDone')}
            </p>
          ) : null}
          {devicesError ? (
            // Never "no device": a lost phone must not look like it was never registered.
            <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-4 font-semibold text-red-800">
              {t('devicesFailed')}
            </p>
          ) : devices.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-ink-600">
              {t('noDevices')}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200/70 rounded-2xl border border-slate-200/80 bg-white shadow-card">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
                    <dt className="text-ink-600">{t('app')}</dt>
                    <dd>{d.app}</dd>
                    <dt className="text-ink-600">{t('platform')}</dt>
                    <dd>{d.platform}</dd>
                    <dt className="text-ink-600">{t('lastSync')}</dt>
                    <dd>
                      {d.last_sync_at
                        ? format.dateTime(new Date(d.last_sync_at), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : t('never')}
                    </dd>
                    <dt className="text-ink-600">{t('status')}</dt>
                    <dd>{d.trust_status === 'active' ? t('active') : t('revoked')}</dd>
                  </dl>
                  {d.trust_status === 'active' ? (
                    <form action={revokeMyDevice}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="deviceId" value={d.id} />
                      <button
                        type="submit"
                        className="min-h-12 rounded-lg border border-red-300 px-4 font-medium text-red-800 hover:bg-red-50"
                      >
                        {t('revoke')}
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="sessions">
          <SectionTitle id="sessions" title={t('sessions')} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <form action={signOut}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className={buttonClass('secondary', 'w-full')}>
                <Icon name="logout" />
                {t('signOut')}
              </button>
            </form>
            <form action={signOutEverywhere}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className={buttonClass('danger', 'w-full')}>
                {t('signOutEverywhere')}
              </button>
            </form>
          </div>
          {failed === 'everywhere' ? (
            <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-4 font-semibold text-red-800">
              {t('everywhereFailed')}
            </p>
          ) : null}
          <p className="mt-2 text-sm text-ink-600">{t('signOutEverywhereHint')}</p>
        </section>
      </div>
    </>
  );
}
