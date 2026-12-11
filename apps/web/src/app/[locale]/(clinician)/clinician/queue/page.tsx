import { getFormatter, getTranslations } from 'next-intl/server';

import { PatientIdentity } from '@/components/orders/PatientIdentity';
import { RemoteLinks } from '@/components/teleconsult/RemoteLinks';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { CHANNEL_ICON } from '@/components/scheduling/channelIcon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { loadQueue } from '@/lib/teleconsult/load';
import { waitingMinutes } from '@/lib/teleconsult/rules';

/** Who is waiting today: arrived at the facility or in the video/audio room, with channel and waiting time. */
export default async function QueuePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('teleconsult');
  const ts = await getTranslations('scheduling');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const loaded = await loadQueue();
  const now = new Date();
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: 'short', timeZone: TIME_ZONE });

  return (
    <>
      <PageHeader
        title={t('queue.title')}
        intro={t('queue.intro')}
        icon="users"
        actions={
          <Link href="/clinician/queue" className={buttonClass('secondary')}>
            {t('queue.refresh')}
          </Link>
        }
      />
      <div className="mx-auto max-w-4xl px-4 py-8">
        {'error' in loaded ? (
          <EmptyState icon="alert" title={t(`load.${loaded.error}`)} text={t('load.text')} />
        ) : loaded.data.queue.length === 0 ? (
          <EmptyState icon="users" title={t('queue.empty')} text={t('queue.emptyText')} />
        ) : (
          <>
            <p className="mb-4 text-sm text-ink-600">
              {t('queue.asOf', { time: time(loaded.data.asOf) })}
            </p>
            <ul className="space-y-3">
              {loaded.data.queue.map((q) => (
                <li key={q.appointment_id}>
                  <Card as="div" className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <PatientIdentity person={q.patient} />
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={q.status === 'in_progress' ? 'brand' : 'neutral'}>
                          {ts(`status.${q.status}`)}
                        </Badge>
                        {q.waiting_since ? (
                          <Badge tone="warning">
                            {t('queue.waiting', { minutes: waitingMinutes(q.waiting_since, now) })}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <p className="flex flex-wrap items-center gap-1.5 text-sm text-ink-600">
                      <Icon name={CHANNEL_ICON[q.channel]} className="h-4 w-4" />
                      {ts(`channel.${q.channel}`)}
                      {' · '}
                      {time(q.starts_at)}
                      {q.patient_joined_at ? (
                        <>
                          {' · '}
                          {t('queue.joinedAt', { time: time(q.patient_joined_at) })}
                        </>
                      ) : null}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <RemoteLinks
                        base="/clinician/schedule"
                        appointmentId={q.appointment_id}
                        channel={q.channel}
                        status={q.status}
                        startsAt={q.starts_at}
                        endsAt={q.ends_at}
                      />
                      {q.encounter_id ? (
                        <Link
                          href={`/clinician/consultations/${q.encounter_id}`}
                          className={buttonClass('secondary')}
                        >
                          {tc('consultation.open')}
                        </Link>
                      ) : (
                        <Link href="/clinician/schedule" className={buttonClass('ghost')}>
                          {t('queue.toSchedule')}
                        </Link>
                      )}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
