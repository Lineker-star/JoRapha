import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Field, FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import { ConfirmEmptyForm } from '@/components/directory/ConfirmEmptyForm';
import { RemovalForm } from '@/components/directory/RemovalForm';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { directoryPlaceSchema, directoryStatusSchema, isLate } from '@/lib/directory/status';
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
      {status.dropped_at ? (
        <FormMessage tone="info">
          {t('dropped', {
            from: status.drop_from ?? 0,
            to: status.drop_to ?? 0,
            date: moment(status.dropped_at),
          })}
        </FormMessage>
      ) : null}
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

/** Safety removals: the removed places, the places that are only on phones, or a search by name. */
async function Removals({ query }: { query: string }) {
  const t = await getTranslations('directoryAdmin.removals');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const searching = query.length >= 2;
  const { data, error } = await supabase
    .schema('api')
    .rpc('directory_places', { p_name: searching ? query : null });
  const parsed = error ? null : z.array(directoryPlaceSchema).safeParse(data);
  const places = parsed?.success ? parsed.data : null;
  const more = (places?.[0]?.total ?? 0) - (places?.length ?? 0);
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      <p className="text-ink-600">{t('intro')}</p>
      <form method="get" className="space-y-3">
        <Field
          label={t('search')}
          name="q"
          type="search"
          minLength={2}
          maxLength={100}
          defaultValue={query}
          required
        />
        <button type="submit" className={buttonClass('secondary')}>
          {t('submit')}
        </button>
      </form>
      {places ? (
        <h3 className="text-lg font-semibold">{t(searching ? 'results' : 'current')}</h3>
      ) : (
        // A failed read must not look like "nothing was removed".
        <FormMessage tone="error">{t('unavailable')}</FormMessage>
      )}
      {places?.length === 0 ? <p>{t(searching ? 'noResult' : 'none')}</p> : null}
      <ul className="space-y-4">
        {places?.map((p) => (
          <li key={p.location_id} className="space-y-2 rounded-2xl border border-slate-200 p-4">
            <p className="font-semibold">{p.name}</p>
            <p className="text-ink-600">
              {[p.organization_name, p.town].filter(Boolean).join(', ')}
            </p>
            <p>{t(p.listed ? 'listed' : 'notListed')}</p>
            <p>{t(p.on_phones ? 'onPhones' : 'notOnPhones')}</p>
            {p.removed_at ? (
              <p className="font-medium text-red-900">
                {t('removed', {
                  date: format.dateTime(new Date(p.removed_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Africa/Douala',
                  }),
                })}
              </p>
            ) : null}
            {p.removal_id && !p.can_restore ? (
              <p>{t('needsCheck')}</p>
            ) : (
              <details>
                <summary className="min-h-12 cursor-pointer py-3 font-medium">
                  {t(p.removal_id ? 'restore' : 'remove')}
                </summary>
                <RemovalForm
                  key={`${p.location_id}:${p.removal_id ?? ''}`}
                  locationId={p.location_id}
                  removalId={p.removal_id}
                  name={`${p.name}, ${[p.organization_name, p.town].filter(Boolean).join(', ')}`}
                />
              </details>
            )}
          </li>
        ))}
      </ul>
      {more > 0 ? <p>{t('more', { count: more })}</p> : null}
    </section>
  );
}

/** Published directory copy and safety removals (platform admins with MFA). It has its own gate, and the database checks too. */
export default async function DirectoryAdminPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ q?: string | string[] }> }) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('directoryAdmin');
  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  return (
    <section className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="text-ink-600">{t('intro')}</p>
      <Status />
      <Removals query={query} />
    </section>
  );
}
