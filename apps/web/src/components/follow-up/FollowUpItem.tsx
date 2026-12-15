import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/Card';
import { dayDate, type FollowUp } from '@/lib/follow-up/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const TONE = { planned: 'brand', done: 'neutral', cancelled: 'danger' } as const;

/** One planned visit: its day, what it is for, who planned it and where it stands. */
export async function FollowUpItem({
  item,
  who,
  children,
}: {
  item: FollowUp;
  who?: string;
  children?: ReactNode;
}) {
  const t = await getTranslations('followUp');
  const format = await getFormatter();
  const day = (value: string, style: 'full' | 'medium' = 'medium') =>
    format.dateTime(dayDate(value), { dateStyle: style, timeZone: TIME_ZONE });
  const stamp = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: TIME_ZONE });
  return (
    <li className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
      {who ? <p className="mb-1 font-bold text-ink-900">{who}</p> : null}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink-900">{item.title}</p>
          <p className="text-sm text-ink-600">{t(`programme.${item.programme}`)}</p>
        </div>
        <Badge tone={item.corrected ? 'neutral' : item.overdue ? 'warning' : TONE[item.status]}>
          {t(`status.${item.corrected ? 'corrected' : item.overdue ? 'overdue' : item.status}`)}
        </Badge>
      </div>
      <p className="mt-2 font-medium text-ink-900">
        {t('dueOn', { date: day(item.due_on, 'full') })}
      </p>
      {item.instructions ? (
        <p className="mt-1 text-sm whitespace-pre-line text-ink-800">{item.instructions}</p>
      ) : null}
      {item.done_on ? (
        <p className="mt-1 text-sm text-ink-700">{t('doneOn', { date: day(item.done_on) })}</p>
      ) : null}
      {item.closed_note ? (
        <p className="mt-1 text-sm text-ink-700">{t('note', { note: item.closed_note })}</p>
      ) : null}
      {item.closed_at ? (
        <p className="mt-1 text-sm text-ink-700">
          {t('closedBy', {
            name: item.closed_by_name ?? t('aClinician'),
            date: stamp(item.closed_at),
          })}
        </p>
      ) : null}
      {item.correction_reason ? (
        <p className="mt-1 text-sm text-ink-700">
          {t('correction', { reason: item.correction_reason })}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-ink-600">
        {t('plannedBy', {
          name: [item.practitioner_name, item.organization_name].filter(Boolean).join(' · '),
          date: stamp(item.created_at),
        })}
      </p>
      {children}
    </li>
  );
}
