import { getFormatter, getTranslations } from 'next-intl/server';

import { BookingPanel, type SlotRow } from '@/components/scheduling/BookingPanel';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { myPatientChoices } from '@/lib/scheduling/load';
import { CHANNELS, doualaToday, TIME_ZONE } from '@/lib/scheduling/rules';
import {
  activeFilters,
  addDays,
  DAY_PARTS,
  filterSlots,
  readSearch,
  searchHref,
  SORTS,
  SPANS,
} from '@/lib/scheduling/search';
import { createSupabaseServerClient } from '@/lib/supabase/server';

type Props = LocaleParams & {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** find_slots returns at most this many times (0028). */
const SLOT_LIMIT = 200;

const control =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

/**
 * Free times for the coming days, searched by clinician, facility or place and filtered by type, day, time of day
 * and price, then the request panel. The search is in the page address: names of clinicians and facilities only,
 * never anything about the patient.
 */
export default async function BookPage({ params, searchParams }: Props) {
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const { userId } = await getAuthState();
  const today = doualaToday();
  const search = readSearch(await searchParams, today);

  const supabase = await createSupabaseServerClient();
  const [slots, choices] = await Promise.all([
    // The facility is filtered on the server, so a facility search is complete even past the row limit.
    supabase.schema('api').rpc('find_slots', {
      p_organization_id: search.org ?? undefined,
      p_channel: search.channel,
      p_from: search.from ?? today,
      p_days: search.days,
    }),
    myPatientChoices(userId ?? ''),
  ]);
  // A failed read must never look like "no free time".
  if (slots.error) throw new Error('could not read the slots');
  const all = slots.data as (SlotRow & { organization_id: string })[];
  const facilities = [
    ...new Map(all.map((s) => [s.organization_id, s.organization_name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = filterSlots(all, search);
  const bookFor = choices
    .filter((c) => c.canBook)
    .map((c) => ({ patientId: c.patientId, label: c.isSelf ? t('book.myself') : (c.name ?? '') }));
  const format = await getFormatter();
  const asOf = format.dateTime(new Date(), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
  });
  const limited = all.length >= SLOT_LIMIT;
  const filters = activeFilters(search);
  const searching = filters > 0 || search.q !== null;

  const chip = (active: boolean) =>
    `inline-flex min-h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium ring-1 ring-inset ${
      active
        ? 'bg-brand-600 text-white ring-brand-600'
        : 'bg-white text-ink-700 ring-slate-300 hover:bg-brand-50'
    }`;

  return (
    <>
      <PageHeader
        title={t('book.title')}
        intro={t('book.intro')}
        icon="calendar"
        actions={
          <Link href="/patient/appointments" className={buttonClass('secondary')}>
            {t('appointments.title')}
          </Link>
        }
      />
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 lg:py-8">
        <form method="get" role="search" className="space-y-3">
          <div className="flex gap-2">
            <label className="relative block flex-1">
              <span className="sr-only">{t('book.search.label')}</span>
              <Icon
                name="search"
                className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-ink-600"
              />
              <input
                type="search"
                name="q"
                defaultValue={search.q ?? ''}
                placeholder={t('book.search.placeholder')}
                maxLength={80}
                autoComplete="off"
                className={`${control} mt-0 pl-10`}
              />
            </label>
            <button type="submit" className={buttonClass('primary')}>
              {t('book.search.submit')}
            </button>
          </div>

          <details
            open={filters > 0}
            className="rounded-2xl border border-slate-200/80 bg-white shadow-card"
          >
            <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 font-semibold text-brand-800">
              <Icon name="settings" className="h-4 w-4" />
              {filters > 0 ? t('book.search.filtersCount', { n: filters }) : t('book.filters')}
            </summary>
            <div className="grid gap-4 border-t border-slate-200/70 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <span className="text-sm font-medium text-ink-900">{t('book.channel')}</span>
                <select name="channel" defaultValue={search.channel ?? ''} className={control}>
                  <option value="">{t('book.allChannels')}</option>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {t(`channel.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">
                  {t('book.search.facility')}
                </span>
                <select name="org" defaultValue={search.org ?? ''} className={control}>
                  <option value="">{t('book.allFacilities')}</option>
                  {facilities.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">{t('book.search.from')}</span>
                <input
                  type="date"
                  name="from"
                  min={today}
                  max={addDays(today, 27)}
                  defaultValue={search.from ?? today}
                  className={control}
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">{t('book.search.days')}</span>
                <select name="days" defaultValue={String(search.days)} className={control}>
                  {SPANS.map((d) => (
                    <option key={d} value={d}>
                      {t('book.search.daysOption', { n: d })}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">{t('book.search.part')}</span>
                <select name="part" defaultValue={search.part ?? ''} className={control}>
                  <option value="">{t('book.search.anyTime')}</option>
                  {DAY_PARTS.map((p) => (
                    <option key={p} value={p}>
                      {t(`book.search.parts.${p}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">
                  {t('book.search.maxPrice')}
                </span>
                <input
                  type="number"
                  name="max"
                  min={0}
                  step={500}
                  inputMode="numeric"
                  defaultValue={search.maxPrice ?? ''}
                  className={control}
                />
                <span className="mt-1 block text-xs text-ink-600">
                  {t('book.search.maxPriceHint')}
                </span>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-900">{t('book.search.sort')}</span>
                <select name="sort" defaultValue={search.sort} className={control}>
                  {SORTS.map((s) => (
                    <option key={s} value={s}>
                      {t(`book.search.sorts.${s}`)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-3">
                <button type="submit" className={buttonClass('primary')}>
                  {t('book.search.apply')}
                </button>
                {searching ? (
                  <Link href="/patient/book" className={buttonClass('secondary')}>
                    {t('book.search.clear')}
                  </Link>
                ) : null}
              </div>
            </div>
          </details>
        </form>

        {/* Quick choice of the type of consultation; keeps the rest of the search. */}
        <nav aria-label={t('book.channel')} className="-mx-4 overflow-x-auto px-4">
          <div className="flex gap-2 pb-1">
            <Link href={searchHref({ ...search, channel: null })} className={chip(!search.channel)}>
              {t('book.allChannels')}
            </Link>
            {CHANNELS.map((c) => (
              <Link
                key={c}
                href={searchHref({ ...search, channel: c })}
                className={chip(search.channel === c)}
              >
                {t(`channel.${c}`)}
              </Link>
            ))}
          </div>
        </nav>

        <div className="space-y-1 text-sm text-ink-600" role="status">
          <p className="font-semibold text-ink-900">
            {t('book.search.results', { n: shown.length })}
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {t('book.asOf', { time: asOf })}
            <Link
              href={searchHref(search)}
              className="font-semibold text-brand-700 hover:underline"
            >
              {t('book.refresh')}
            </Link>
          </p>
          {limited ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-950">
              {t('book.search.limited', { n: SLOT_LIMIT })}
              {search.sort === 'price' ? ` ${t('book.search.limitedPrice')}` : null}
            </p>
          ) : null}
        </div>

        {shown.length === 0 ? (
          searching ? (
            <EmptyState
              icon="search"
              title={
                limited
                  ? t('book.search.noMatchLimited', { n: SLOT_LIMIT })
                  : t('book.search.noMatch')
              }
              text={limited ? t('book.search.noMatchLimitedText') : t('book.search.noMatchText')}
              action={
                <Link href="/patient/book" className={buttonClass('secondary')}>
                  {t('book.search.clear')}
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon="calendar"
              title={
                search.days === 14
                  ? t('book.empty')
                  : t('book.search.emptyDays', { n: search.days })
              }
              text={t('book.emptyText')}
              action={
                <Link href="/directory" className={buttonClass('secondary')}>
                  {t('book.directory')}
                </Link>
              }
            />
          )
        ) : (
          <BookingPanel slots={shown} bookFor={bookFor} />
        )}
      </div>
    </>
  );
}
