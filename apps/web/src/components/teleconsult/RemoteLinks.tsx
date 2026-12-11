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
}: {
  base: '/patient/appointments' | '/clinician/schedule';
  appointmentId: string;
  channel: string;
  status: string;
  startsAt: string;
  endsAt: string;
}) {
  const t = await getTranslations('teleconsult');
  const now = new Date();
  const call = callLinkShown(channel, status, startsAt, endsAt, now);
  const thread = threadLinkShown(channel, status, endsAt, now);
  if (!call && !thread) return null;
  return (
    <>
      {call ? (
        <Link href={`${base}/${appointmentId}/call`} className={buttonClass('primary')}>
          <Icon name={channel === 'audio' ? 'phone' : 'video'} className="h-5 w-5" />
          {t('links.join')}
        </Link>
      ) : null}
      {thread ? (
        <Link href={`${base}/${appointmentId}/messages`} className={buttonClass('secondary')}>
          <Icon name="message" className="h-5 w-5" />
          {t('links.messages')}
        </Link>
      ) : null}
    </>
  );
}
