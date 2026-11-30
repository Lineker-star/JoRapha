import {
  coarse,
  DAYS,
  isStale,
  type ListedFacility,
  nearestFacilities,
  type Position,
  SEARCH_RADIUS_KM,
  SERVICE_TYPES,
  type ServiceType,
  type StoredDirectory,
  TOWNS,
} from '@jorapha/domain';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Linking, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { readDirectory, refreshDirectory } from '../lib/directoryStore';

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-12 justify-center rounded-xl border px-4 ${selected ? 'border-brand-600 bg-brand-600' : 'border-ink-200'}`}
    >
      <Text className={`text-base ${selected ? 'font-semibold text-white' : 'text-ink-900'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

function FacilityRow({
  facility,
  day,
}: {
  facility: ListedFacility;
  day: (value: string) => string;
}) {
  const { t } = useTranslation();
  const [showHours, setShowHours] = useState(false);
  const { hours, hours_updated_at: hoursUpdatedAt, phone } = facility;
  const services = SERVICE_TYPES.filter((s) => facility.services.includes(s));
  return (
    <View className="mb-4 gap-2 rounded-2xl border border-ink-200 p-4">
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink-900">
        {facility.name}
      </Text>
      <Text className="text-base text-ink-900">
        {t(`directory.types.${facility.facility_type}`)}
      </Text>
      <Text className="text-base text-ink-600">
        {t('directory.mobile.distance', { km: facility.distance_km })}
      </Text>
      <Text className="text-base text-ink-600">
        {[facility.address, facility.town, facility.region].filter(Boolean).join(', ')}
      </Text>
      <Text className="text-base text-ink-900">
        {services.length > 0
          ? services.map((s) => t(`directory.services.${s}`)).join(', ')
          : t('directory.noServices')}
      </Text>
      {phone ? (
        <SecondaryButton
          label={phone}
          onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => undefined)}
        />
      ) : (
        <Text className="text-base text-ink-600">{t('directory.noPhone')}</Text>
      )}
      {hours && hoursUpdatedAt ? (
        <>
          <SecondaryButton
            label={t('directory.hours')}
            onPress={() => setShowHours((open) => !open)}
          />
          {showHours ? (
            <View className="gap-1">
              {DAYS.map((d) => (
                <Text key={d} className="text-base text-ink-900">
                  {t('directory.mobile.hoursLine', {
                    day: t(`directory.days.${d}`),
                    hours:
                      hours[d] === undefined
                        ? t('directory.notGiven')
                        : (hours[d] ?? t('directory.closed')),
                  })}
                </Text>
              ))}
              <Text className="text-sm text-ink-600">
                {t('directory.mobile.hoursUpdated', { date: day(hoursUpdatedAt) })}
              </Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text className="text-base text-ink-600">{t('directory.noHours')}</Text>
      )}
      <Text className="text-sm text-ink-600">
        {t('directory.mobile.lastVerified', { date: day(facility.last_verified_at) })}
      </Text>
    </View>
  );
}

/**
 * Facility directory: works offline from the saved list and always shows that list's date and version. The search
 * runs on the phone, so the approximate position never leaves it and is never saved.
 */
export function DirectoryScreen({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const [directory, setDirectory] = useState<StoredDirectory | null>(null);
  const [state, setState] = useState<'loading' | 'refreshing' | 'ready'>('loading');
  const [problem, setProblem] = useState<'refreshFailed' | 'notSaved' | null>(null);
  const [service, setService] = useState<ServiceType | null>(null);
  const [place, setPlace] = useState<(Position & { id: string }) | null>(null);
  const [asking, setAsking] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async (current: StoredDirectory | null) => {
    setState('refreshing');
    const result = await refreshDirectory(current);
    if (result) setDirectory(result.directory);
    setProblem(result ? (result.saved ? null : 'notSaved') : 'refreshFailed');
    setNow(Date.now());
    setState('ready');
  }, []);

  useEffect(() => {
    let active = true;
    // The saved list is shown first, without waiting for the network.
    void readDirectory().then((saved) => {
      if (!active) return;
      setDirectory(saved);
      void refresh(saved);
    });
    return () => {
      active = false;
    };
  }, [refresh]);

  async function locate() {
    setAsking(false);
    setLocationFailed(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return setLocationFailed(true);
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      setPlace({
        id: 'here',
        ...coarse({ lat: fix.coords.latitude, lng: fix.coords.longitude }),
      });
    } catch {
      setLocationFailed(true);
    }
  }

  const results = useMemo(
    () => (directory && place ? nearestFacilities(directory.facilities, place, service) : []),
    [directory, place, service],
  );
  const day = useCallback(
    (value: string) => new Date(value).toLocaleDateString(i18n.language),
    [i18n.language],
  );

  const header = (
    <View className="gap-4 pb-4">
      <SecondaryButton label={t('directory.mobile.back')} onPress={onBack} />
      <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
        {t('directory.title')}
      </Text>

      {directory ? (
        <View className="gap-1">
          <Text className="text-base font-semibold text-ink-900">
            {t('directory.mobile.lastUpdated', {
              date: new Date(directory.confirmedAt).toLocaleString(i18n.language),
            })}
          </Text>
          <Text className="text-sm text-ink-600">
            {t('directory.mobile.version', {
              version: directory.version.slice(0, 8),
              date: day(directory.generatedAt),
            })}
          </Text>
        </View>
      ) : null}
      {directory && isStale(directory.confirmedAt, now) ? (
        <Message tone="error">{t('directory.mobile.stale')}</Message>
      ) : null}
      {state === 'refreshing' ? (
        <Message tone="info">{t('directory.mobile.refreshing')}</Message>
      ) : null}
      {state === 'ready' && problem === 'refreshFailed' ? (
        <Message tone="info">
          {directory ? t('directory.mobile.savedCopy') : t('directory.mobile.noCopy')}
        </Message>
      ) : null}
      {state === 'ready' && problem === 'notSaved' ? (
        <Message tone="error">{t('directory.mobile.notSaved')}</Message>
      ) : null}
      {state === 'ready' ? (
        <SecondaryButton
          label={t('directory.mobile.refresh')}
          onPress={() => void refresh(directory)}
        />
      ) : null}

      {directory ? (
        <>
          <Text className="text-base font-semibold text-ink-900">{t('directory.service')}</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            <Choice
              label={t('directory.allServices')}
              selected={service === null}
              onPress={() => setService(null)}
            />
            {SERVICE_TYPES.map((s) => (
              <Choice
                key={s}
                label={t(`directory.services.${s}`)}
                selected={service === s}
                onPress={() => setService(s)}
              />
            ))}
          </View>
          <Text className="text-base font-semibold text-ink-900">{t('directory.town')}</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {TOWNS.map((town) => (
              <Choice
                key={town.id}
                label={t(`directory.towns.${town.id}`)}
                selected={place?.id === town.id}
                onPress={() => {
                  setLocationFailed(false);
                  setPlace(town);
                }}
              />
            ))}
            <Choice
              label={t('directory.useLocation')}
              selected={place?.id === 'here'}
              onPress={() => setAsking(true)}
            />
          </View>
          {asking ? (
            <View className="gap-3 rounded-2xl border border-brand-600 p-4">
              <Text className="text-lg font-semibold text-ink-900">
                {t('directory.consent.title')}
              </Text>
              <Text className="text-base text-ink-900">{t('directory.consent.mobile')}</Text>
              <PrimaryButton label={t('directory.consent.accept')} onPress={() => void locate()} />
              <SecondaryButton
                label={t('directory.consent.refuse')}
                onPress={() => setAsking(false)}
              />
            </View>
          ) : null}
          {locationFailed ? <Message tone="error">{t('directory.locationFailed')}</Message> : null}
          {place ? <Message tone="info">{t('directory.callFirst')}</Message> : null}
        </>
      ) : null}
    </View>
  );

  if (state === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator />
      </View>
    );
  }
  return (
    <SafeAreaView className="flex-1 bg-white">
      <FlatList
        data={results}
        keyExtractor={(f) => f.id}
        renderItem={({ item }) => <FacilityRow facility={item} day={day} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          directory && place ? (
            <Text className="text-base text-ink-900">
              {t('directory.mobile.empty', { km: SEARCH_RADIUS_KM })}
            </Text>
          ) : undefined
        }
        contentContainerClassName="px-6 pb-10 pt-4"
      />
    </SafeAreaView>
  );
}
