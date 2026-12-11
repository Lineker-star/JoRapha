import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import {
  type AppointmentStatus,
  type Channel,
  type ReasonCode,
  statusTone,
  TIME_ZONE,
} from '@/lib/scheduling/rules';

import { CHANNEL_ICON } from './channelIcon';

/** One appointment line: time, status, who and where. Actions are passed in by the page. */
export async function AppointmentCard({
  startsAt,
  endsAt,
  status,
  reasonCode,
  channel,
  title,
  lines,
  children,
}: {
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  reasonCode: ReasonCode | null;
  channel: Channel;
  title: string;
  lines: (string | null)[];
  children?: ReactNode;
}) {
  const t = await getTranslations('scheduling');
  const format = await getFormatter();
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: 'short', timeZone: TIME_ZONE });
  return (
    <li className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex w-20 shrink-0 flex-col items-center rounded-xl bg-brand-50 px-2 py-2 text-brand-800">
          <span className="text-lg font-bold">{time(startsAt)}</span>
          <span className="text-xs">{time(endsAt)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{title}</p>
            <Badge tone={statusTone(status)}>{t(`status.${status}`)}</Badge>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-600">
            <Icon name={CHANNEL_ICON[channel]} className="h-4 w-4" />
            {t(`channel.${channel}`)}
          </p>
          {lines
            .filter((l): l is string => Boolean(l))
            .map((l, i) => (
              <p key={i} className="text-sm text-ink-600">
                {l}
              </p>
            ))}
          {reasonCode ? (
            <p className="mt-1 text-sm text-ink-600">{t(`reason.${reasonCode}`)}</p>
          ) : null}
        </div>
      </div>
      {children ? <div className="mt-4 flex flex-wrap gap-2">{children}</div> : null}
    </li>
  );
}
