import { getFormatter, getTranslations } from 'next-intl/server';

import { Badge, EmptyState } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { Stat } from '@/components/ui/Stat';
import { Link } from '@/i18n/navigation';
import {
  type AppointmentStatus,
  type Channel,
  doualaToday,
  groupByDay,
  holdExpired,
  statusTone,
  TIME_ZONE,
} from '@/lib/scheduling/rules';

import { CHANNEL_ICON } from './channelIcon';

export interface DayRow {
  appointment_id: string;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  status: AppointmentStatus;
  hold_expires_at?: string;
  /** Patient for a clinician, clinician for a facility. */
  who: string | null;
  /** For a clinician: birth date, sex and JoRapha ID, to tell apart patients with the same name. */
  identity?: string | null;
}

/** The day at a glance: four numbers and the next appointments. `rows` null: the schedule could not be read. */
export async function DayOverview({ rows, href }: { rows: DayRow[] | null; href: string }) {
  const t = await getTranslations('staffHome');
  const ts = await getTranslations('scheduling');
  const format = await getFormatter();
  const day = doualaToday();
  const today = rows
    ? (groupByDay(rows.map((r) => ({ ...r }))).find(([d]) => d === day)?.[1] ?? [])
    : null;
  const count = (...s: AppointmentStatus[]) =>
    today && today.filter((r) => s.includes(r.status)).length;
  const now = new Date().getTime();
  const active = (r: DayRow) =>
    ['requested', 'confirmed', 'checked_in', 'in_progress'].includes(r.status) &&
    !(r.hold_expires_at && holdExpired(r.status, r.hold_expires_at));
  const toConfirm = rows && rows.filter((r) => r.status === 'requested' && active(r)).length;
  const next = (rows ?? [])
    .filter((r) => active(r) && new Date(r.ends_at).getTime() > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 5);
  const unavailable = t('unavailable');

  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <section aria-labelledby="today">
        <SectionTitle id="today" title={t('today')} />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Stat
            label={t('todayCount')}
            value={today && today.filter((r) => active(r) || r.status === 'completed').length}
            unavailable={unavailable}
            icon="calendar"
            href={href}
          />
          <Stat
            label={t('toConfirm')}
            value={toConfirm}
            unavailable={unavailable}
            icon="clock"
            tone="amber"
            href={href}
          />
          <Stat
            label={t('waiting')}
            value={count('checked_in')}
            unavailable={unavailable}
            icon="users"
            tone="slate"
          />
          <Stat
            label={t('done')}
            value={count('completed')}
            unavailable={unavailable}
            icon="check"
            tone="green"
          />
        </div>
      </section>
      <section aria-labelledby="upnext" className="min-w-0">
        <SectionTitle id="upnext" title={t('nextPatients')} href={href} more={t('openSchedule')} />
        {rows === null ? (
          <p role="alert" className="mt-3 rounded-2xl bg-amber-50 p-4 text-amber-900">
            {unavailable}
          </p>
        ) : next.length === 0 ? (
          <div className="mt-3">
            <EmptyState icon="calendar" title={t('noneToday')} text={t('noneTodayText')} />
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
            {next.map((r) => (
              <li key={r.appointment_id}>
                <Link
                  href={href}
                  className="flex min-h-16 items-center gap-3 px-4 py-2.5 active:bg-slate-50 lg:hover:bg-slate-50"
                >
                  <span className="w-16 shrink-0 text-center">
                    <span className="block font-bold tabular-nums">
                      {format.dateTime(new Date(r.starts_at), {
                        timeStyle: 'short',
                        timeZone: TIME_ZONE,
                      })}
                    </span>
                    <span className="block text-xs text-ink-600">
                      {format.dateTime(new Date(r.starts_at), {
                        day: 'numeric',
                        month: 'short',
                        timeZone: TIME_ZONE,
                      })}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {r.who ?? ts('schedule.patient')}
                    </span>
                    {r.identity ? (
                      <span className="block truncate text-xs text-ink-600">{r.identity}</span>
                    ) : null}
                    <span className="flex items-center gap-1.5 text-sm text-ink-600">
                      <Icon name={CHANNEL_ICON[r.channel]} className="h-4 w-4" />
                      {ts(`channel.${r.channel}`)}
                    </span>
                  </span>
                  <Badge tone={statusTone(r.status)}>{ts(`status.${r.status}`)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
