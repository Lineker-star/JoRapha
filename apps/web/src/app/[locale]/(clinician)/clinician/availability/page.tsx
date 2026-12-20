import { getFormatter, getTranslations } from 'next-intl/server';

import { AvailabilityForm, type RoleChoice } from '@/components/scheduling/AvailabilityForm';
import { CHANNEL_ICON } from '@/components/scheduling/channelIcon';
import { SchedForm } from '@/components/scheduling/SchedForm';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { STAFF_ROLES } from '@/lib/credentialing/rules';
import { withdrawAvailability } from '@/lib/scheduling/actions';
import { type Channel, doualaToday } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface RuleRow {
  rule_id: string;
  organization_name: string;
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
}

const TONE = {
  pending: 'warning',
  approved: 'brand',
  rejected: 'danger',
  withdrawn: 'neutral',
} as const;

/** The clinician's weekly hours: what is waiting for approval, what patients can book, and a form for more. */
export default async function ClinicianAvailabilityPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const tr = await getTranslations('credentialing.roles');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();

  const [rules, mine] = await Promise.all([
    supabase.schema('api').rpc('my_availability'),
    supabase.schema('api').rpc('my_application'),
  ]);
  if (rules.error || mine.error) throw new Error('could not read the availability');
  const practitioner = (mine.data as { id: string; can_practise: boolean }[])[0];

  // My active roles and the places of their facilities (the database checks again when I propose).
  const roleLabel = (code: string) =>
    (STAFF_ROLES as readonly string[]).includes(code)
      ? tr(code as (typeof STAFF_ROLES)[number])
      : code;
  let roles: RoleChoice[] = [];
  if (practitioner?.can_practise) {
    const r = await supabase
      .schema('provider')
      .from('practitioner_role')
      .select('id, organization_id, role_code')
      .eq('practitioner_id', practitioner.id)
      .eq('status', 'active');
    if (r.error) throw new Error('could not read the roles');
    const orgIds = [...new Set(r.data.map((x) => x.organization_id as string))];
    const [orgs, places] = orgIds.length
      ? await Promise.all([
          supabase.schema('provider').from('organization').select('id, name').in('id', orgIds),
          supabase
            .schema('provider')
            .from('location')
            .select('id, name, organization_id')
            .in('organization_id', orgIds)
            .eq('status', 'active')
            .order('name'),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
        ];
    if (orgs.error || places.error) throw new Error('could not read the facilities');
    roles = r.data.map((x) => ({
      id: x.id as string,
      label: `${(orgs.data as { id: string; name: string }[]).find((o) => o.id === x.organization_id)?.name ?? ''} · ${roleLabel(x.role_code as string)}`,
      locations: (places.data as { id: string; name: string; organization_id: string }[])
        .filter((p) => p.organization_id === x.organization_id)
        .map((p) => ({ id: p.id, name: p.name })),
    }));
  }
  const list = rules.data as RuleRow[];
  const hhmm = (v: string) => v.slice(0, 5);

  return (
    <>
      <PageHeader
        title={t('availability.title')}
        intro={t('availability.intro')}
        icon="clock"
        actions={
          <Link href="/clinician/schedule" className={buttonClass('secondary')}>
            {t('schedule.title')}
          </Link>
        }
      />
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 lg:grid-cols-[1fr_420px]">
        <section aria-labelledby="my-hours" className="space-y-3">
          <h2 id="my-hours" className="text-lg font-semibold">
            {t('availability.mine')}
          </h2>
          {list.length === 0 ? (
            <EmptyState icon="clock" title={t('availability.empty')} />
          ) : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li
                  key={r.rule_id}
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {t('availability.line', {
                        day: t(`weekday.${r.weekday}` as 'weekday.1'),
                        from: hhmm(r.start_time),
                        to: hhmm(r.end_time),
                      })}
                    </span>
                    <Badge tone={TONE[r.status]}>{t(`ruleStatus.${r.status}`)}</Badge>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-600">
                    <Icon name={CHANNEL_ICON[r.channel]} className="h-4 w-4" />
                    {`${t(`channel.${r.channel}`)} · ${r.organization_name}`}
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
                      ? ` · ${t('availability.until', {
                          date: format.dateTime(new Date(`${r.valid_to}T12:00:00Z`), {
                            dateStyle: 'medium',
                          }),
                        })}`
                      : ''}
                    {r.channel === 'in_person'
                      ? ` · ${
                          r.price_xaf === null
                            ? t('price.askFacility')
                            : t('price.amount', { amount: format.number(r.price_xaf) })
                        }`
                      : ` · ${t('price.free')}`}
                  </p>
                  {r.decision_note ? (
                    <p className="mt-2 rounded-lg bg-surface-muted px-3 py-2 text-sm">
                      {t('availability.note', { note: r.decision_note })}
                    </p>
                  ) : null}
                  {r.status === 'pending' || r.status === 'approved' ? (
                    <SchedForm
                      action={withdrawAvailability}
                      submitLabel={t('availability.withdraw')}
                      tone="danger"
                      hidden={{ ruleId: r.rule_id }}
                      className="mt-3 space-y-2"
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside>
          <Card>
            <h2 className="text-lg font-semibold">{t('availability.add')}</h2>
            <div className="mt-4">
              {roles.length > 0 ? (
                <AvailabilityForm roles={roles} today={doualaToday()} />
              ) : (
                <p className="text-sm text-ink-600">{t('availability.noRole')}</p>
              )}
            </div>
          </Card>
        </aside>
      </div>
    </>
  );
}
