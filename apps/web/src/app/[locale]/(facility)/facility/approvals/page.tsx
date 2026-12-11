import { getFormatter, getTranslations } from 'next-intl/server';

import { CHANNEL_ICON } from '@/components/scheduling/channelIcon';
import { DecisionForm } from '@/components/scheduling/DecisionForm';
import { Badge, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import type { Channel } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface RuleRow {
  rule_id: string;
  practitioner_name: string | null;
  location_name: string | null;
  channel: Channel;
  weekday: number;
  start_time: string;
  end_time: string;
  slot_minutes: number;
  price_xaf: number | null;
  valid_from: string;
  valid_to: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  decision_note: string | null;
  created_at: string;
  proposed_by_me: boolean;
}

/** Facility admins check hours, place, channel and price before patients can book them (decision 4). */
export default async function FacilityApprovalsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('scheduling');
  const format = await getFormatter();
  const facilities = await myAdminFacilities(userId ?? '');
  const supabase = await createSupabaseServerClient();
  const lists = await Promise.all(
    facilities.map((f) =>
      supabase.schema('api').rpc('facility_availability', { p_organization_id: f.id }),
    ),
  );
  if (lists.some((l) => l.error)) throw new Error('could not read the availability');
  const hhmm = (v: string) => v.slice(0, 5);

  return (
    <>
      <PageHeader title={t('approvals.title')} intro={t('approvals.intro')} icon="check" />
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        {facilities.length === 0 ? (
          <EmptyState icon="building" title={t('approvals.noFacility')} />
        ) : null}
        {facilities.map((f, i) => {
          const rows = (lists[i]!.data as RuleRow[]).filter(
            (r) => r.status === 'pending' || r.status === 'approved',
          );
          const pending = rows.filter((r) => r.status === 'pending');
          return (
            <section key={f.id} aria-labelledby={`f-${f.id}`} className="space-y-3">
              <h2 id={`f-${f.id}`} className="flex items-center gap-2 text-lg font-semibold">
                {f.name}
                {pending.length ? (
                  <Badge tone="warning">{t('approvals.waiting', { count: pending.length })}</Badge>
                ) : null}
              </h2>
              {rows.length === 0 ? (
                <EmptyState icon="check" title={t('approvals.empty')} />
              ) : (
                <ul className="space-y-3">
                  {rows.map((r) => (
                    <li
                      key={r.rule_id}
                      className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">
                          {r.practitioner_name ?? t('book.clinician')}
                        </p>
                        <Badge tone={r.status === 'pending' ? 'warning' : 'brand'}>
                          {t(`ruleStatus.${r.status}`)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm">
                        {t('availability.line', {
                          day: t(`weekday.${r.weekday}` as 'weekday.1'),
                          from: hhmm(r.start_time),
                          to: hhmm(r.end_time),
                        })}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-600">
                        <Icon name={CHANNEL_ICON[r.channel]} className="h-4 w-4" />
                        {t(`channel.${r.channel}`)}
                        {r.location_name ? ` · ${r.location_name}` : ''}
                      </p>
                      <p className="text-sm text-ink-600">
                        {t('availability.details', {
                          minutes: r.slot_minutes,
                          from: format.dateTime(new Date(`${r.valid_from}T12:00:00Z`), {
                            dateStyle: 'medium',
                          }),
                        })}
                        {r.valid_to
                          ? ` · ${t('approvals.until', {
                              date: format.dateTime(new Date(`${r.valid_to}T12:00:00Z`), {
                                dateStyle: 'medium',
                              }),
                            })}`
                          : ` · ${t('approvals.noEnd')}`}
                        {r.channel === 'in_person'
                          ? ` · ${
                              r.price_xaf === null
                                ? t('price.askFacility')
                                : t('price.amount', { amount: format.number(r.price_xaf) })
                            }`
                          : ` · ${t('price.free')}`}
                      </p>
                      {r.status === 'pending' ? (
                        r.proposed_by_me ? (
                          <p className="mt-3 text-sm text-ink-600">{t('approvals.ownRule')}</p>
                        ) : (
                          <DecisionForm ruleId={r.rule_id} />
                        )
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
