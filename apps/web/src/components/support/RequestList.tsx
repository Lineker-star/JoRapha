import { getFormatter, getTranslations } from 'next-intl/server';

import { Badge } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { requestTone, type SupportRequest } from '@/lib/support/rules';

/** Requests as tappable rows, for the person who wrote them or for the team. */
export async function RequestList({
  requests,
  base,
  staff = false,
}: {
  requests: SupportRequest[];
  base: string;
  staff?: boolean;
}) {
  const t = await getTranslations('support');
  const format = await getFormatter();
  return (
    <ul className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
      {requests.map((r) => (
        <li key={r.id}>
          <Link
            href={`${base}/${r.id}`}
            className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50 active:bg-slate-100"
          >
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-words text-ink-900">
                  {r.subject ?? t('subjectHidden')}
                </span>
                <Badge tone={requestTone(r.status, staff)}>
                  {t(staff ? `staffStatus.${r.status}` : `status.${r.status}`)}
                </Badge>
              </span>
              <span className="mt-0.5 block text-sm text-ink-600">
                {[
                  t('number', { number: r.number }),
                  t(`category.${r.category}`),
                  staff ? (r.requester_name ?? t('noName')) : null,
                  format.dateTime(new Date(r.last_message_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: TIME_ZONE,
                  }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {staff && r.status === 'open' && r.waiting_since ? (
                <span className="mt-0.5 block text-sm font-medium text-ink-900">
                  {t('staff.waiting', {
                    time: format.dateTime(new Date(r.waiting_since), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: TIME_ZONE,
                    }),
                    count: Math.max(r.unanswered ?? 1, 1),
                  })}
                </span>
              ) : null}
              {staff && r.assigned ? (
                <span className="mt-0.5 block text-sm text-ink-600">
                  {r.assigned_to_me
                    ? t('staff.mine')
                    : t('staff.takenBy', { name: r.assigned_name ?? t('noName') })}
                </span>
              ) : null}
            </span>
            <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-ink-400" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
