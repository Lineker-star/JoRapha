import { getTranslations } from 'next-intl/server';

import { CHANNEL_ICON } from '@/components/scheduling/channelIcon';
import { RemoteLinks } from '@/components/teleconsult/RemoteLinks';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { doualaToday } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row {
  appointment_id: string;
  encounter_id: string | null;
  channel: 'in_person' | 'video' | 'audio' | 'chat';
  status: string;
  starts_at: string;
  ends_at: string;
}

/**
 * Step 3.5: the call and the message thread of this consultation, when it is a remote one. Found through the
 * existing api.clinician_appointments (yesterday and today), so no new database function is needed. Nothing is shown
 * for an in-person consultation or when the appointment cannot be read.
 */
export async function RemotePanel({ encounterId }: { encounterId: string }) {
  const supabase = await createSupabaseServerClient();
  const yesterday = doualaToday(new Date(new Date().getTime() - 86_400_000));
  const { data, error } = await supabase
    .schema('api')
    .rpc('clinician_appointments', { p_from: yesterday, p_days: 2 });
  const t = await getTranslations('clinical.consultation.remote');
  if (error || !Array.isArray(data)) {
    // Never look like an in-person consultation when the lookup failed: a patient may be waiting remotely.
    return (
      <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
        {t('loadError')}{' '}
        <Link href="/clinician/schedule" className="underline">
          {t('toSchedule')}
        </Link>
      </p>
    );
  }
  const row = (data as Row[]).find((r) => r.encounter_id === encounterId);
  if (!row || row.channel === 'in_person') return null;
  const ts = await getTranslations('scheduling');
  return (
    <Card className="border-brand-200 bg-brand-50/60">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
            <Icon name={CHANNEL_ICON[row.channel]} className="h-5 w-5 text-brand-700" />
            {t('title', { channel: ts(`channel.${row.channel}`) })}
          </h2>
          <p className="mt-1 text-sm text-ink-700">{t('text')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <RemoteLinks
            base="/clinician/schedule"
            appointmentId={row.appointment_id}
            channel={row.channel}
            status={row.status}
            startsAt={row.starts_at}
            endsAt={row.ends_at}
            newTab
          />
        </div>
      </div>
    </Card>
  );
}
