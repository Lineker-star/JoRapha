import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { GrantRoleForm, RegistrationSwitch } from '@/components/testenv/TestEnvForms';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const statusSchema = z.object({
  environment: z.enum(['unset', 'test', 'production']),
  registration_enabled: z.boolean(),
  synthetic: z.boolean(),
});

/**
 * Test-environment tools for a platform administrator (migration 0024). Everything is refused by the database unless
 * the project was marked as a test environment with the one-time setup (docs/ops/test-environment.md).
 */
export default async function TestEnvironmentPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('testEnv');
  const supabase = await createSupabaseServerClient();
  const [status, organizations] = await Promise.all([
    supabase.schema('api').rpc('test_environment_status'),
    supabase
      .schema('provider')
      .from('organization')
      .select('id, name')
      .eq('status', 'active')
      .order('name'),
  ]);
  if (status.error || organizations.error) throw new Error('could not read the test environment');
  const s = statusSchema.parse(status.data);

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-ink-600">{t('intro')}</p>
      </div>
      {s.environment !== 'test' ? (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-amber-900" data-testid="not-test">
          {t(s.environment === 'production' ? 'notTest.production' : 'notTest.unset')}
        </p>
      ) : (
        <>
          <p className="rounded-lg bg-amber-50 px-4 py-3 font-medium text-amber-900">
            {t('syntheticOnly')}
          </p>
          <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
            <h2 className="text-xl font-semibold">{t('registration.title')}</h2>
            <p>{s.registration_enabled ? t('registration.isOpen') : t('registration.isClosed')}</p>
            <RegistrationSwitch open={s.registration_enabled} />
          </section>
          <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
            <h2 className="text-xl font-semibold">{t('roles.title')}</h2>
            <p className="text-ink-600">{t('roles.intro')}</p>
            <GrantRoleForm organizations={organizations.data} />
          </section>
        </>
      )}
    </div>
  );
}
