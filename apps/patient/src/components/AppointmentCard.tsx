import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Appointment, holdExpired, moveOf, type Visits } from '../lib/appointments';
import { BRAND, Icon, type IconName } from './Icon';

export const CHANNEL: Record<Appointment['channel'], IconName> = {
  in_person: 'building',
  video: 'video',
  audio: 'phone',
  chat: 'message',
};

/** Times are Cameroon time, whatever the phone is set to. */
export const inCameroon = (
  iso: string,
  language: string,
  options: Intl.DateTimeFormatOptions,
): string => new Date(iso).toLocaleString(language, { ...options, timeZone: 'Africa/Douala' });

/** One visit. A request is not a visit yet: dashed, amber and in words, never like a confirmed one. */
export function AppointmentCard({
  a,
  visits,
  now,
}: {
  a: Appointment;
  visits: Visits;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const waiting = a.status === 'requested';
  const expired = holdExpired(a, now);
  const move = moveOf(a, visits, now);
  const reasonKey = `scheduling.reason.${a.reason_code}`;
  const reason =
    !expired && (a.status === 'cancelled' || a.status === 'declined') && i18n.exists(reasonKey)
      ? t(reasonKey as 'scheduling.reason.declined')
      : null;
  const tone =
    waiting && !expired ? 'border-2 border-dashed border-amber-400 bg-white' : 'bg-white';
  const badge = waiting
    ? 'bg-amber-100 text-amber-900'
    : a.status === 'confirmed' || a.status === 'checked_in' || a.status === 'in_progress'
      ? 'bg-brand-100 text-brand-900'
      : 'bg-slate-100 text-slate-700';
  const ended = expired || ['declined', 'completed', 'no_show', 'cancelled'].includes(a.status);
  const tile = ended ? 'bg-slate-200' : waiting ? 'bg-amber-100' : 'bg-brand-200';
  return (
    <View accessible className={`gap-3 rounded-3xl p-5 ${tone}`}>
      {/* First: the next visit may be a child's. */}
      <Text className="text-sm font-semibold text-ink-900">
        {a.mine ? t('mobile.app.forMe') : t('mobile.app.forWho', { name: a.patient_name ?? '' })}
      </Text>
      <View className="flex-row gap-4">
        <View className={`w-16 items-center self-start rounded-2xl py-2 ${tile}`}>
          <Text className="text-2xl font-extrabold text-brand-950">
            {inCameroon(a.starts_at, i18n.language, { day: 'numeric' })}
          </Text>
          <Text className="text-xs font-semibold text-brand-950">
            {inCameroon(a.starts_at, i18n.language, { month: 'short' })}
          </Text>
        </View>
        <View className="flex-1 gap-1">
          <Text className="text-base font-bold text-brand-950">
            {inCameroon(a.starts_at, i18n.language, {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
          <Text className="text-lg font-extrabold text-ink-900">
            {a.practitioner_name ?? t('scheduling.book.clinician')}
          </Text>
          <Text className="text-sm text-ink-600">
            {[a.organization_name, a.location_name].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            <Icon name={CHANNEL[a.channel]} size={18} color={BRAND} />
            <Text className="text-sm text-ink-600">{t(`scheduling.channel.${a.channel}`)}</Text>
            <Text className={`overflow-hidden rounded-full px-3 py-1 text-xs font-bold ${badge}`}>
              {expired ? t('scheduling.reason.not_answered') : t(`scheduling.status.${a.status}`)}
            </Text>
          </View>
        </View>
      </View>
      {reason ? <Text className="text-sm text-ink-900">{reason}</Text> : null}
      {move ? (
        <Text className="text-sm text-amber-900">
          {/* Shared with the website, whose placeholders are written {when}. */}
          {move.kind === 'pending'
            ? t('scheduling.move.pending')
            : t('scheduling.move.replaces').replace(
                '{when}',
                inCameroon(move.when, i18n.language, { dateStyle: 'medium', timeStyle: 'short' }),
              )}
        </Text>
      ) : null}
      {waiting && !expired ? (
        <Text className="text-sm text-amber-900">
          {t('mobile.app.waitingUntil', {
            time: inCameroon(a.hold_expires_at, i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </Text>
      ) : null}
    </View>
  );
}
