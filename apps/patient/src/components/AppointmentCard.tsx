import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Appointment, holdExpired } from '../lib/appointments';
import { BRAND, Icon, type IconName } from './Icon';

const CHANNEL: Record<Appointment['channel'], IconName> = {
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
export function AppointmentCard({ a, now }: { a: Appointment; now: number }) {
  const { t, i18n } = useTranslation();
  const waiting = a.status === 'requested';
  const expired = holdExpired(a, now);
  const tone =
    waiting && !expired
      ? 'border-2 border-dashed border-amber-400 bg-white'
      : 'border border-brand-100 bg-white';
  const badge = waiting
    ? 'bg-amber-100 text-amber-900'
    : a.status === 'confirmed' || a.status === 'checked_in' || a.status === 'in_progress'
      ? 'bg-brand-100 text-brand-900'
      : 'bg-slate-100 text-slate-700';
  return (
    <View accessible className={`gap-2 rounded-3xl p-5 ${tone}`}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-lg font-bold text-brand-900">
          {inCameroon(a.starts_at, i18n.language, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </Text>
        <Text className={`overflow-hidden rounded-full px-3 py-1 text-xs font-semibold ${badge}`}>
          {expired ? t('scheduling.reason.not_answered') : t(`scheduling.status.${a.status}`)}
        </Text>
      </View>
      <Text className="text-base font-semibold text-ink-900">
        {a.practitioner_name ?? t('scheduling.book.clinician')}
      </Text>
      <Text className="text-sm text-ink-600">
        {[a.organization_name, a.location_name].filter(Boolean).join(' · ')}
      </Text>
      <View className="flex-row items-center gap-2">
        <Icon name={CHANNEL[a.channel]} size={18} color={BRAND} />
        <Text className="text-sm text-ink-600">{t(`scheduling.channel.${a.channel}`)}</Text>
      </View>
      <Text className="text-sm font-medium text-ink-900">
        {a.mine ? t('mobile.app.forMe') : t('mobile.app.forWho', { name: a.patient_name ?? '' })}
      </Text>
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
