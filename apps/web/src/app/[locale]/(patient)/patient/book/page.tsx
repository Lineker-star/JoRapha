import { getFormatter, getTranslations } from 'next-intl/server';

import { BookingPanel, type SlotRow } from '@/components/scheduling/BookingPanel';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { myPatientChoices } from '@/lib/scheduling/load';
import { CHANNELS, type Channel, doualaToday, TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

type Props = LocaleParams & {
  searchParams: Promise<{ org?: string | string[]; channel?: string | string[] }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Open slots for the next 14 days, filtered by facility and channel, then the request panel. */
export default async function BookPage({ params, searchParams }: Props) {
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const { userId } = await getAuthState();
  const sp = await searchParams;
  const org = typeof sp.org === 'string' && UUID.test(sp.org) ? sp.org : null;
  const channel =
    typeof sp.channel === 'string' && (CHANNELS as readonly string[]).includes(sp.channel)
      ? (sp.channel as Channel)
      : null;

  const supabase = await createSupabaseServerClient();
  const [slots, choices] = await Promise.all([
    supabase
      .schema('api')
      .rpc('find_slots', { p_channel: channel, p_from: doualaToday(), p_days: 14 }),
    myPatientChoices(userId ?? ''),
  ]);
  // A failed read must never look like "no free time".
  if (slots.error) throw new Error('could not read the slots');
  const all = slots.data as (SlotRow & { organization_id: string })[];
  const facilities = [
    ...new Map(all.map((s) => [s.organization_id, s.organization_name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = org ? all.filter((s) => s.organization_id === org) : all;
  const bookFor = choices
    .filter((c) => c.canBook)
    .map((c) => ({ patientId: c.patientId, label: c.isSelf ? t('book.myself') : (c.name ?? '') }));
  const format = await getFormatter();
  const asOf = format.dateTime(new Date(), { timeStyle: 'short', timeZone: TIME_ZONE });

  const filterHref = (next: { org?: string | null; channel?: string | null }) => {
    const q = new URLSearchParams();
    const o = next.org === undefined ? org : next.org;
    const c = next.channel === undefined ? channel : next.channel;
    if (o) q.set('org', o);
    if (c) q.set('channel', c);
    const s = q.toString();
    return s ? `/patient/book?${s}` : '/patient/book';
  };
  const chip = (active: boolean) =>
    `inline-flex min-h-10 items-center rounded-full px-4 text-sm font-medium ring-1 ring-inset ${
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
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <nav aria-label={t('book.filters')} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Link href={filterHref({ channel: null })} className={chip(!channel)}>
              {t('book.allChannels')}
            </Link>
            {CHANNELS.map((c) => (
              <Link key={c} href={filterHref({ channel: c })} className={chip(channel === c)}>
                {t(`channel.${c}`)}
              </Link>
            ))}
          </div>
          {facilities.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              <Link href={filterHref({ org: null })} className={chip(!org)}>
                {t('book.allFacilities')}
              </Link>
              {facilities.map(([id, name]) => (
                <Link key={id} href={filterHref({ org: id })} className={chip(org === id)}>
                  {name}
                </Link>
              ))}
            </div>
          ) : null}
        </nav>
        <p
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600"
          role="status"
        >
          {t('book.asOf', { time: asOf })}
          <Link href={filterHref({})} className="font-semibold text-brand-700 hover:underline">
            {t('book.refresh')}
          </Link>
        </p>
        {shown.length === 0 ? (
          <EmptyState
            icon="calendar"
            title={t('book.empty')}
            text={t('book.emptyText')}
            action={
              <Link href="/directory" className={buttonClass('secondary')}>
                {t('book.directory')}
              </Link>
            }
          />
        ) : (
          <BookingPanel slots={shown} bookFor={bookFor} />
        )}
      </div>
    </>
  );
}
