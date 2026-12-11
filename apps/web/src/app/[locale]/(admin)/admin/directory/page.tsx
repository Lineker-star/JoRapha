import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Field, FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import { ConfirmEmptyForm } from '@/components/directory/ConfirmEmptyForm';
import { RemovalForm, type RemovalStep } from '@/components/directory/RemovalForm';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import {
  type DirectoryPlace,
  directoryPlaceSchema,
  directoryStatusSchema,
  isLate,
} from '@/lib/directory/status';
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
      {status.left_places.length > 0 ? (
        <details>
          <summary className="min-h-12 cursor-pointer py-3 font-medium">
            {t('left', { count: status.left_places.length })}
          </summary>
          <ul className="list-disc space-y-1 pl-6">
            {status.left_places.map((p) => (
              <li key={p.id}>
                {t('leftPlace', { name: p.name, id: p.id.slice(-6), date: moment(p.left_at) })}
              </li>
            ))}
          </ul>
        </details>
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

/** One place with everything needed to recognize it, its history, and the one step that is possible now. */
async function Place({ place }: { place: DirectoryPlace }) {
  const t = await getTranslations('directoryAdmin.removals');
  const td = await getTranslations('directory');
  const format = await getFormatter();
  const moment = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    });
  const d = place.details;
  const id = place.location_id.slice(-6);
  const kind = d.kind ? td(`types.${d.kind}`) : t('otherKind');
  const address = [d.address, d.town, d.region].filter(Boolean).join(', ') || t('notGiven');
  const phone = d.phone ?? t('notGiven');
  const step: RemovalStep = !place.removal_id ? 'remove' : place.can_restore ? 'restore' : 'check';
  return (
    <li className="space-y-2 rounded-2xl border border-slate-200/80 bg-white shadow-card p-4">
      <h4 className="font-semibold">{d.name}</h4>
      {place.published_name && place.published_name !== d.name ? (
        <p className="font-medium">{t('publishedName', { name: place.published_name })}</p>
      ) : null}
      <p>{[d.organization, kind].join(' · ')}</p>
      <p>{t('address', { address })}</p>
      <p>{t('phone', { phone })}</p>
      <p>
        {d.lat !== null && d.lng !== null
          ? t('position', { lat: String(d.lat), lng: String(d.lng) })
          : t('noPosition')}
      </p>
      <p>
        {d.services.length > 0
          ? d.services.map((s) => td(`services.${s}`)).join(', ')
          : td('noServices')}
      </p>
      <p>
        {d.checked_at && d.check_source && d.checked_by
          ? t('checked', {
              date: moment(d.checked_at),
              source: td(`sources.${d.check_source}`),
              by: d.checked_by,
            })
          : t('notChecked')}
      </p>
      <p className="text-ink-600">{t('id', { id })}</p>
      <p>{t(place.listed ? 'listed' : 'notListed')}</p>
      <p>{t(place.on_phones ? 'onPhones' : 'notOnPhones')}</p>
      {place.removed_at ? (
        <p className="font-medium text-red-900">
          {t('removed', { date: moment(place.removed_at) })}
        </p>
      ) : null}
      {place.history.length > 0 ? (
        <div>
          <p className="font-medium">{t('history')}</p>
          <ul className="space-y-2">
            {place.history.map((h) => (
              <li key={`${h.acted_at}:${h.action}`} className="text-sm">
                {t(`actions.${h.action}`, {
                  date: moment(h.acted_at),
                  by: h.acted_by,
                  reason: h.reason,
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <details>
        <summary className="min-h-12 cursor-pointer py-3 font-medium">{t(`steps.${step}`)}</summary>
        <RemovalForm
          key={[place.location_id, place.removal_id, step, place.details_version].join(':')}
          step={step}
          locationId={place.location_id}
          removalId={place.removal_id}
          version={place.details_version}
          description={t('description', {
            name: d.name,
            organization: d.organization,
            kind,
            address,
            phone,
            id,
          })}
        />
      </details>
    </li>
  );
}

/** Safety removals: the removed places, the recent changes, the places only in the published copy, or a search. */
async function Removals({ query }: { query: string }) {
  const t = await getTranslations('directoryAdmin.removals');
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
          <Place key={p.location_id} place={p} />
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
