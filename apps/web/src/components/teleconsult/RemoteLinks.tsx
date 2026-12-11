import { getTranslations } from 'next-intl/server';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { callLinkShown, threadLinkShown } from '@/lib/teleconsult/rules';

/** "Join the call" and "Messages" for a remote appointment, shown only when they can be used. */
export async function RemoteLinks({
  base,
  appointmentId,
  channel,
  status,
  startsAt,
  endsAt,
  newTab = false,
}: {
  base: '/patient/appointments' | '/clinician/schedule';
  appointmentId: string;
  channel: string;
  status: string;
  startsAt: string;
  endsAt: string;
  /** From the consultation screen: keep the chart (and an unsaved note) open in its own tab. */
  newTab?: boolean;
}) {
  const t = await getTranslations('teleconsult');
  const now = new Date();
  const call = callLinkShown(channel, status, startsAt, endsAt, now);
  const thread = threadLinkShown(channel, status, endsAt, now);
  if (!call && !thread) return null;
  const tab = newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
  const hint = newTab ? <span className="sr-only">{t('links.newTab')}</span> : null;
  return (
    <>
      {call ? (
        <Link href={`${base}/${appointmentId}/call`} className={buttonClass('primary')} {...tab}>
          <Icon name={channel === 'audio' ? 'phone' : 'video'} className="h-5 w-5" />
          {t('links.join')}
          {hint}
        </Link>
      ) : null}
      {thread ? (
        <Link
          href={`${base}/${appointmentId}/messages`}
          className={buttonClass('secondary')}
          {...tab}
        >
          <Icon name="message" className="h-5 w-5" />
          {t('links.messages')}
          {hint}
        </Link>
      ) : null}
    </>
  );
}
