import { getTranslations } from 'next-intl/server';

import { PatientIdentity } from '@/components/orders/PatientIdentity';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { loadThread } from '@/lib/teleconsult/load';
import type { Thread } from '@/lib/teleconsult/rules';

import { CallRoom } from './CallRoom';
import { ChatThread } from './ChatThread';
import { SafetyBanner } from './SafetyBanner';

type Base = '/patient/appointments' | '/clinician/schedule';

async function Refused({ base, error }: { base: Base; error: 'notAllowed' | 'tryAgain' }) {
  const t = await getTranslations('teleconsult');
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <SafetyBanner organization={null} phone={null} />
      <EmptyState icon="lock" title={t(`load.${error}`)} text={t('load.text')} />
      <p className="mt-6 text-center">
        <Link href={base} className={buttonClass('secondary')}>
          {t('links.back')}
        </Link>
      </p>
    </div>
  );
}

/** Who the appointment is for, on every call and message screen (wrong-patient protection). */
async function Who({ thread }: { thread: Thread }) {
  const t = await getTranslations('teleconsult');
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50 p-4">
      <p className="text-xs font-semibold tracking-wide text-brand-800 uppercase">
        {t(thread.side === 'clinician' ? 'who.patient' : 'who.for')}
      </p>
      <PatientIdentity person={thread.patient} className="mt-1" />
    </div>
  );
}

/** Messages of one remote appointment, with the permanent safety banner. */
export async function MessagesView({ base, appointmentId }: { base: Base; appointmentId: string }) {
  const t = await getTranslations('teleconsult');
  const loaded = await loadThread(appointmentId);
  if ('error' in loaded) return <Refused base={base} error={loaded.error} />;
  const thread = loaded.data;
  return (
    <>
      <PageHeader
        title={t('thread.title')}
        intro={t('thread.intro', {
          clinician: thread.clinician ?? '',
          organization: thread.organization ?? '',
        })}
        icon="message"
        actions={
          <Link href={base} className={buttonClass('secondary')}>
            {t('links.back')}
          </Link>
        }
      />
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <SafetyBanner organization={thread.organization} phone={thread.organization_phone} />
        <Who thread={thread} />
        <p className="text-sm text-ink-700">{t('thread.notLive')}</p>
        <ChatThread appointmentId={appointmentId} thread={thread} />
      </div>
    </>
  );
}

/** The video/audio room of one appointment. */
export async function CallView({ base, appointmentId }: { base: Base; appointmentId: string }) {
  const t = await getTranslations('teleconsult');
  const loaded = await loadThread(appointmentId);
  if ('error' in loaded) return <Refused base={base} error={loaded.error} />;
  const thread = loaded.data;
  if (thread.channel !== 'video' && thread.channel !== 'audio') {
    return <Refused base={base} error="notAllowed" />;
  }
  return (
    <>
      <PageHeader
        title={t(thread.channel === 'audio' ? 'call.titleAudio' : 'call.titleVideo')}
        intro={t('thread.intro', {
          clinician: thread.clinician ?? '',
          organization: thread.organization ?? '',
        })}
        icon={thread.channel === 'audio' ? 'phone' : 'video'}
        actions={
          <Link href={base} className={buttonClass('secondary')}>
            {t('links.back')}
          </Link>
        }
      />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        <SafetyBanner organization={thread.organization} phone={thread.organization_phone} />
        <Who thread={thread} />
        <CallRoom
          appointmentId={appointmentId}
          channel={thread.channel}
          messagesHref={`${base}/${appointmentId}/messages`}
        />
      </div>
    </>
  );
}

export async function LoadingView() {
  const t = await getTranslations('teleconsult');
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-600" role="status">
      {t('load.loading')}
    </div>
  );
}
