import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { AppointmentCard } from '../components/AppointmentCard';
import { BRAND, Icon, type IconName } from '../components/Icon';
import { TabScreen, useLoaded, useNow } from '../components/screen';
import { Message } from '../components/ui';
import { VisitsStatus } from '../components/VisitsStatus';
import { splitAppointments } from '../lib/appointments';
import { loadAppointments } from '../lib/inbox';

const helloImage = require('../../assets/images/hello.webp');

function Tile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 w-[30%] flex-grow items-center gap-2 rounded-2xl py-3 active:bg-brand-50"
    >
      <View className="h-14 w-14 items-center justify-center rounded-2xl bg-brand-100">
        <Icon name={icon} size={28} color={BRAND} />
      </View>
      <Text className="text-center text-xs font-semibold text-ink-900">{label}</Text>
    </Pressable>
  );
}

/** The first tab: the next visit, then everything else one tap away. */
export function HomeTab({
  onAppointments,
  onFindCare,
  onNotices,
  onRecord,
  onProfile,
  onBook,
}: {
  onAppointments: () => void;
  onFindCare: () => void;
  onNotices: () => void;
  onRecord: () => void;
  onProfile: () => void;
  onBook: () => void;
}) {
  const { t } = useTranslation();
  const visits = useLoaded(loadAppointments);
  const now = useNow();
  const next = visits.data ? splitAppointments(visits.data.rows, now).upcoming[0] : undefined;
  return (
    <TabScreen
      title={t('mobile.patient.title')}
      intro={t('mobile.patient.body')}
      refreshing={visits.loading && visits.data !== null}
      onRefresh={visits.reload}
    >
      <Image
        source={helloImage}
        accessibilityLabel={t('mobile.patient.imageAlt')}
        contentFit="cover"
        style={{ width: '100%', aspectRatio: 2, borderRadius: 24 }}
      />
      <View className="flex-row flex-wrap justify-between gap-y-1 rounded-3xl border border-brand-100 bg-white p-3">
        <Tile icon="plus" label={t('mobile.app.book')} onPress={onBook} />
        <Tile icon="calendar" label={t('app.nav.appointments')} onPress={onAppointments} />
        <Tile icon="mapPin" label={t('app.nav.findCare')} onPress={onFindCare} />
        <Tile icon="file" label={t('mobile.record.open')} onPress={onRecord} />
        <Tile icon="bell" label={t('app.nav.notifications')} onPress={onNotices} />
        <Tile icon="lock" label={t('mobile.auth.settings.title')} onPress={onProfile} />
      </View>
      <View className="gap-3">
        <Text accessibilityRole="header" className="text-xl font-bold text-brand-900">
          {t('mobile.app.next')}
        </Text>
        {visits.failed ? (
          <Message tone="error">{t('mobile.app.visitsFailed')}</Message>
        ) : visits.data === null ? (
          <ActivityIndicator color={BRAND} />
        ) : next ? (
          <AppointmentCard a={next} visits={visits.data} now={now} />
        ) : (
          <Text className="text-base text-ink-600">{t('scheduling.appointments.none')}</Text>
        )}
        {visits.data ? <VisitsStatus visits={visits.data} at={visits.at} /> : null}
      </View>
    </TabScreen>
  );
}
