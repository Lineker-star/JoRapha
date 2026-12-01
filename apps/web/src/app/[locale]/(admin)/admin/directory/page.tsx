import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { FormMessage } from '@/components/auth/FormParts';
import { ConfirmEmptyForm } from '@/components/directory/ConfirmEmptyForm';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { directoryStatusSchema, isLate } from '@/lib/directory/status';
import { createSupabaseServerClient } from '@/lib/supabase/server';

async function Status() {
  const t = await getTranslations('directoryAdmin');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('directory_status');
  const rows = error ? null : z.array(directoryStatusSchema).length(1).safeParse(data);
  const status = rows?.success ? rows.data[0] : undefined;
  // A failed read must not look like "everything is fine".
  if (!status) return <FormMessage tone="error">{t('unavailable')}</FormMessage>;
  const moment = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    });

  return (
    <div className="space-y-4">
      <p>
        {status.checked_at
          ? t('published', { count: status.facility_count, date: moment(status.checked_at) })
          : t('neverPublished')}
      </p>
      {isLate(status) ? <FormMessage tone="error">{t('late')}</FormMessage> : null}
      {status.hold_reason && status.hold_id && status.held_at ? (
        <>
          <FormMessage tone="error">
            {t(`holds.${status.hold_reason}`, {
              count: status.hold_count ?? 0,
              date: moment(status.held_at),
            })}
          </FormMessage>
          <p>{t('whileHeld')}</p>
          {status.hold_reason === 'empty' ? (
            <ConfirmEmptyForm key={status.hold_id} holdId={status.hold_id} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Published directory copy (platform admins with MFA). It has its own gate, and the database checks too. */
export default async function DirectoryAdminPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('directoryAdmin');
  return (
    <section className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="text-ink-600">{t('intro')}</p>
      <Status />
    </section>
  );
}
