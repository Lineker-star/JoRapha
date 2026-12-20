import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Text, View } from 'react-native';

import { AppointmentCard } from '../components/AppointmentCard';
import { BRAND } from '../components/Icon';
import { TabScreen, useLoaded, useNow } from '../components/screen';
import { Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { VisitActions } from '../components/VisitActions';
import { VisitsStatus } from '../components/VisitsStatus';
import { threadLinkShown } from '@jorapha/domain';

import { type Appointment, joinable, splitAppointments } from '../lib/appointments';
import { loadAppointments } from '../lib/inbox';

/** The person's visits and those of the people they help. Calls open on the website; messages open here. */
export function AppointmentsTab({
  onBook,
  onMove,
  onJoin,
  onMessages,
}: {
  onBook: () => void;
  onMove: (a: Appointment) => void;
  onJoin: () => void;
  onMessages: (a: Appointment) => void;
}) {
  const { t } = useTranslation();
  const visits = useLoaded(loadAppointments);
  const now = useNow();
  const [cancelled, setCancelled] = useState<string | null>(null);
  const data = visits.data;
  const split = data ? splitAppointments(data.rows, now) : null;
  return (
    <TabScreen
      title={t('scheduling.appointments.title')}
      intro={t('scheduling.appointments.intro')}
      refreshing={visits.loading && visits.data !== null}
      onRefresh={visits.reload}
    >
      <PrimaryButton icon="plus" label={t('mobile.app.book')} onPress={onBook} />
      {cancelled ? (
        <Message tone="info">{t('mobile.app.booking.cancelled', { what: cancelled })}</Message>
      ) : null}
      {visits.failed ? (
        <>
          <Message tone="error">{t('mobile.app.visitsFailed')}</Message>
          <SecondaryButton label={t('mobile.record.retry')} onPress={visits.reload} />
        </>
      ) : data === null || split === null ? (
        <ActivityIndicator color={BRAND} />
      ) : (
        <>
          <VisitsStatus visits={data} at={visits.at} />
          <Text accessibilityRole="header" className="text-xl font-extrabold text-brand-950">
            {t('scheduling.appointments.upcoming')}
          </Text>
          {split.upcoming.length === 0 ? (
            <Text className="text-base text-ink-600">{t('scheduling.appointments.none')}</Text>
          ) : (
            <View className="gap-3">
              {split.upcoming.map((a) => (
                <View key={a.appointment_id} className="gap-2">
                  <AppointmentCard a={a} visits={data} now={now} />
                  <VisitActions
                    a={a}
                    visits={data}
                    now={now}
                    onMove={onMove}
                    onJoin={onJoin}
                    onMessages={onMessages}
                    onCancelled={(what) => {
                      setCancelled(what);
                      visits.reload();
                    }}
                  />
                </View>
              ))}
              {split.upcoming.some((a) => joinable(a) && a.channel !== 'chat') ? (
                <Text className="text-sm text-ink-600">{t('mobile.app.booking.joinOnWeb')}</Text>
              ) : null}
            </View>
          )}
          {split.past.length > 0 ? (
            <View className="gap-3">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-brand-950">
                {t('scheduling.appointments.past')}
              </Text>
              {split.past.map((a) => (
                <View key={a.appointment_id} className="gap-2">
                  <AppointmentCard a={a} visits={data} now={now} />
                  {/* Messages stay open 72 hours after a remote visit (0031). */}
                  {threadLinkShown(a.channel, a.status, a.ends_at, new Date(now)) ? (
                    <SecondaryButton
                      icon="message"
                      label={t('mobile.app.messages.open')}
                      onPress={() => onMessages(a)}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </>
      )}
    </TabScreen>
  );
}
