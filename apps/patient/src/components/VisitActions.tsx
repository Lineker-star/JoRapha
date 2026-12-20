import { threadLinkShown } from '@jorapha/domain';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Appointment, canMove, joinable, type Visits } from '../lib/appointments';
import { cancelVisit } from '../lib/booking';
import { inCameroon } from './AppointmentCard';
import { Message, PrimaryButton, SecondaryButton } from './ui';

/**
 * What can be done with one coming visit: change its time, cancel it, read and write its messages, or join its call
 * (on the website, for now). The
 * database checks each one again. A cancellation names the person and the time, and is asked twice.
 */
export function VisitActions({
  a,
  visits,
  now,
  onMove,
  onJoin,
  onMessages,
  onCancelled,
}: {
  a: Appointment;
  visits: Visits;
  now: number;
  onMove: (a: Appointment) => void;
  onJoin: () => void;
  onMessages: (a: Appointment) => void;
  /** Says so and reads the list again: what is shown is out of date. */
  onCancelled: (what: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const when = inCameroon(a.starts_at, i18n.language, { dateStyle: 'full', timeStyle: 'short' });
  const who = a.mine
    ? t('mobile.app.forMe')
    : t('mobile.app.forWho', { name: a.patient_name ?? '' });

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await cancelVisit(a.appointment_id);
    setBusy(false);
    if (result.done) {
      setAsking(false);
      onCancelled(`${who} · ${when}`);
    } else
      setError(
        result.error === 'unconfirmed'
          ? t('mobile.app.booking.cancelUnconfirmed')
          : t(`scheduling.errors.${result.error}`),
      );
  }

  if (asking)
    return (
      <View className="gap-3 rounded-3xl bg-white p-5">
        <Text accessibilityLiveRegion="polite" className="text-lg font-extrabold text-brand-950">
          {t('scheduling.appointments.cancelQuestion')}
        </Text>
        <Text className="text-base text-ink-900">{`${who} · ${when}`}</Text>
        {error ? <Message tone="error">{error}</Message> : null}
        <PrimaryButton
          label={t('scheduling.appointments.cancelConfirm')}
          disabled={busy}
          onPress={() => void cancel()}
        />
        <SecondaryButton
          label={t('mobile.app.booking.keep')}
          disabled={busy}
          onPress={() => {
            setAsking(false);
            setError(null);
          }}
        />
      </View>
    );

  const move = canMove(a, visits, now);
  // Calls (video, phone) open on the website; a message visit is its thread.
  const join = joinable(a) && a.channel !== 'chat';
  const thread = threadLinkShown(a.channel, a.status, a.ends_at, new Date(now));
  const cancellable = a.can_cancel && Date.parse(a.starts_at) > now;
  if (!move && !join && !thread && !cancellable) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {thread ? (
        <View className="min-w-[45%] flex-1">
          <PrimaryButton
            icon="message"
            label={t('mobile.app.messages.open')}
            accessibilityLabel={`${t('mobile.app.messages.open')}, ${who}, ${when}`}
            onPress={() => onMessages(a)}
          />
        </View>
      ) : null}
      {join ? (
        <View className="min-w-[45%] flex-1">
          <PrimaryButton
            icon={a.channel === 'audio' ? 'phone' : 'video'}
            label={t('mobile.app.booking.join')}
            accessibilityLabel={`${t('mobile.app.booking.join')}, ${who}, ${when}`}
            onPress={onJoin}
          />
        </View>
      ) : null}
      {move ? (
        <View className="min-w-[45%] flex-1">
          <SecondaryButton
            icon="calendar"
            label={t('scheduling.move.action')}
            accessibilityLabel={`${t('scheduling.move.action')}, ${who}, ${when}`}
            onPress={() => onMove(a)}
          />
        </View>
      ) : null}
      {cancellable ? (
        <View className="min-w-[45%] flex-1">
          <SecondaryButton
            label={t('scheduling.appointments.cancel')}
            accessibilityLabel={`${t('scheduling.appointments.cancel')}, ${who}, ${when}`}
            onPress={() => setAsking(true)}
          />
        </View>
      ) : null}
    </View>
  );
}
