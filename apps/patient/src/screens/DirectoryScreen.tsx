import {
  DAYS,
  distanceLabel,
  HIDE_AFTER_DAYS,
  hoursAreOld,
  isStale,
  isTooOld,
  type ListedFacility,
  MAX_RESULTS,
  nearestFacilities,
  referenceTime,
  ROUNDING_ERROR_KM,
  SEARCH_RADIUS_KM,
  type Region,
  REGIONS,
  SERVICE_TYPES,
  type ServiceType,
  type Start,
  type StoredDirectory,
  type TownId,
  TOWNS,
  usableFacilities,
  usablePosition,
  withoutRemoved,
} from '@jorapha/domain';
import { emergencyNotice, resolveLocale } from '@jorapha/i18n';
import * as Location from 'expo-location';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Linking,
  Pressable,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmergencyLine } from '../components/screen';
import { Message, PrimaryButton, SecondaryButton } from '../components/ui';
import type { ReadResult, RefreshFailure } from '../lib/directoryCache';
import {
  checkDirectoryRemovals,
  readDirectory,
  refreshDirectory,
  subscribeToDirectory,
} from '../lib/directoryStore';

/** Where distances start: a town centre, or the person's approximate position. */
type Place = Start & { id: TownId | 'here' };

const LOCATION_TIMEOUT_MS = 20_000;
/** How often the ages and the safety removals are checked again while the screen stays open. */
const AGE_CHECK_MS = 10 * 60_000;
/** After a failed check for safety removals: 15 s, then longer, up to about 1 to 1.5 minutes. */
const FIRST_RETRY_MS = 15_000;
const MAX_RETRY_MS = 60_000;
/** Coming back to the app does not ask again sooner than this after a check that worked. */
const MIN_INTERVAL_MS = 15_000;

/** Resolves once the app is in the foreground (the permission prompt puts it in the background). */
function whenActive(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      subscription.remove();
      resolve();
    });
  });
}

/** One position, or null after a timeout (indoors and offline it may never come). */
function currentPosition(): Promise<Location.LocationObject | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low })
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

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
  from,
  errorKm,
  day,
  now,
}: {
  facility: ListedFacility;
  from: string;
  errorKm: number;
  day: (value: string) => string;
  now: number;
}) {
  const { t } = useTranslation();
  const [showHours, setShowHours] = useState(false);
  const { hours, hours_updated_at: hoursUpdatedAt, hours_source: hoursSource, phone } = facility;
  const distance = distanceLabel(facility.distance_km, errorKm);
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
        {distance.kind === 'under'
          ? t('directory.mobile.near', { km: distance.km, from })
          : t('directory.mobile.distance', { km: distance.km, error: distance.error, from })}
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
      {hours === 'unavailable' ? (
        <Text className="text-base text-ink-600">{t('directory.hoursUnavailable')}</Text>
      ) : hours && hoursUpdatedAt && hoursSource ? (
        <>
          <SecondaryButton
            label={t('directory.hours')}
            onPress={() => setShowHours((open) => !open)}
          />
          {hoursAreOld(hoursUpdatedAt, now) ? (
            <Text className="text-sm text-amber-900">{t('directory.hoursOld')}</Text>
          ) : null}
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
                {t('directory.mobile.hoursUpdated', {
                  date: day(hoursUpdatedAt),
                  source: t(`directory.sources.${hoursSource}`),
                })}
              </Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text className="text-base text-ink-600">{t('directory.noHours')}</Text>
      )}
      <Text className="text-sm text-ink-600">
        {t('directory.mobile.lastVerified', {
          date: day(facility.last_verified_at),
          source: t(`directory.sources.${facility.last_verified_source}`),
        })}
      </Text>
    </View>
  );
}

/**
 * Facility directory: works offline from the saved list and always shows that list's date and version. The search
 * runs on the phone, so the approximate position never leaves it and is never saved.
 */
export function DirectoryScreen({
  onBack,
  startRequest,
}: {
  onBack: () => void;
  /**
   * Call when a location request starts. Its answer says whether it may go on, right now (not at the last render):
   * the app is in the foreground, and it was not locked and the account did not change since the start.
   */
  startRequest: () => () => boolean;
}) {
  const { t, i18n } = useTranslation();
  const [directory, setDirectory] = useState<StoredDirectory | null>(null);
  const [state, setState] = useState<'loading' | 'refreshing' | 'ready'>('loading');
  // Two separate facts: a failed update must not hide that the list is not saved.
  const [failure, setFailure] = useState<RefreshFailure | null>(null);
  const [notSaved, setNotSaved] = useState(false);
  const [removalsFailed, setRemovalsFailed] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [service, setService] = useState<ServiceType | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [region, setRegion] = useState<Region>(REGIONS[0]);
  const [locating, setLocating] = useState(false);
  // Only the latest location request counts. Choosing a town, a new request, a real lock, sign-out or leaving the
  // screen makes earlier ones ignored, before a position is requested if possible.
  const locationRequest = useRef(0);
  const [asking, setAsking] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const show = useCallback((result: ReadResult) => {
    setDirectory(result.directory);
    setNotSaved(!result.saved);
    setRemovalsFailed(result.removalsFailed);
    setUnreadable(result.unreadable);
    // With the new list: an old time could hide it or call it old.
    setNow(Date.now());
  }, []);

  const refresh = useCallback(async () => {
    setState('refreshing');
    const result = await refreshDirectory();
    show(result);
    setFailure(result.failure);
    setState('ready');
  }, [show]);

  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryMs = FIRST_RETRY_MS;
    let lastWorked = -Infinity;
    // Safety removals are checked when the app comes back, every few minutes, and soon again after a failure: this
    // also finds a connection that came back while the screen stayed open. The random part keeps phones apart.
    const check = async () => {
      clearTimeout(retry);
      setNow(Date.now());
      const failed = await checkDirectoryRemovals();
      if (!active) return;
      clearTimeout(retry);
      if (failed) {
        retry = setTimeout(
          () => {
            if (AppState.currentState === 'active') void check();
          },
          retryMs * (1 + Math.random() / 2),
        );
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
      } else {
        retryMs = FIRST_RETRY_MS;
        lastWorked = performance.now();
      }
    };
    // Every change is shown as soon as it arrives, also in the middle of a slow download.
    const unsubscribe = subscribeToDirectory(show);
    // The saved list is shown first, without waiting for the network.
    void readDirectory().then(async (saved) => {
      if (!active) return;
      show(saved);
      await refresh();
      if (active) void check();
    });
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setNow(Date.now());
      if (performance.now() - lastWorked >= MIN_INTERVAL_MS) void check();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void check();
    }, AGE_CHECK_MS);
    return () => {
      active = false;
      clearTimeout(retry);
      clearInterval(timer);
      unsubscribe();
      subscription.remove();
    };
  }, [refresh, show]);

  // Android's Back returns from the directory instead of leaving the app.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => subscription.remove();
    }, [onBack]),
  );

  useEffect(
    () => () => {
      locationRequest.current++;
    },
    [],
  );

  function chooseTown(town: Place) {
    locationRequest.current++;
    setLocating(false);
    setLocationFailed(false);
    setPlace(town);
  }

  /** Another region: the results of a town in the old one must not stay below it. Keeps the person's own position. */
  function chooseRegion(next: Region) {
    setRegion(next);
    if (place && place.id !== 'here' && next !== region) setPlace(null);
  }

  function cancelLocate(request: number) {
    if (request !== locationRequest.current) return;
    locationRequest.current++;
    setLocating(false);
  }

  async function locate() {
    const request = ++locationRequest.current;
    const isCurrent = () => request === locationRequest.current;
    const allowed = startRequest();
    setAsking(false);
    setLocationFailed(false);
    setPlace(null); // old results must not stay under a failed or pending request
    setLocating(true);
    let here: Start | null = null;
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      await whenActive();
      // Re-checked at once: the app may have just locked, before this screen is unmounted.
      if (!isCurrent() || !allowed()) return cancelLocate(request);
      const fix = permission.granted ? await currentPosition() : null;
      if (!isCurrent() || !allowed()) return cancelLocate(request);
      if (fix) {
        here = usablePosition({
          lat: fix.coords.latitude,
          lng: fix.coords.longitude,
          accuracy: fix.coords.accuracy,
        });
      }
    } catch {
      here = null;
    }
    if (!isCurrent()) return;
    setLocating(false);
    setLocationFailed(here === null);
    setPlace(here && { id: 'here', ...here });
  }

  const facilities = useMemo(
    () => (directory ? usableFacilities(directory, now) : []),
    [directory, now],
  );
  const results = useMemo(
    () => (place ? nearestFacilities(facilities, place, service) : []),
    [facilities, place, service],
  );
  const day = useCallback(
    (value: string) =>
      new Date(value).toLocaleDateString(i18n.language, {
        dateStyle: 'medium',
        timeZone: 'Africa/Douala',
      }),
    [i18n.language],
  );

  const moment = (value: string) =>
    new Date(value).toLocaleString(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    });
  const from =
    !place || place.id === 'here'
      ? t('directory.fromHere')
      : t('directory.mobile.fromTown', {
          town: TOWNS.find((town) => town.id === place.id)?.name ?? '',
        });
  const hasPlaces = facilities.length > 0;
  const tooOld = directory !== null && isTooOld(directory, now);
  const paused = directory?.updatesPaused ?? false;
  // Places whose own check is too old: they exist, so "no facilities" would be wrong.
  const hidden = directory && !tooOld ? withoutRemoved(directory).length - facilities.length : 0;
  const notice = emergencyNotice(resolveLocale(i18n.language));

  const header = (
    <View className="gap-4 pb-4">
      <SecondaryButton label={t('directory.mobile.back')} onPress={onBack} />
      <SecondaryButton
        label={t('mobile.switchLanguage')}
        onPress={() => void i18n.changeLanguage(i18n.language === 'fr' ? 'en' : 'fr')}
      />
      <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
        {t('directory.title')}
      </Text>

      {/* Approved text only, exactly as written (packages/i18n/content/README.md). Also works offline. */}
      {notice ? (
        <View className="rounded-2xl border-2 border-red-700 bg-red-50 p-4">
          <Text className="text-base font-medium text-red-900">{notice}</Text>
        </View>
      ) : (
        <EmergencyLine />
      )}

      {directory ? (
        <View className="gap-1">
          <Text className="text-base font-semibold text-ink-900">
            {t('directory.mobile.lastUpdated', {
              date: moment(directory.confirmedAt),
            })}
          </Text>
          <Text className="text-sm text-ink-600">
            {t('directory.mobile.version', { version: directory.version.slice(0, 8) })}
          </Text>
        </View>
      ) : null}
      {directory && paused ? (
        <Message tone="error">
          {t('directory.mobile.paused', { date: moment(directory.confirmedAt) })}
          {hasPlaces ? ` ${t('directory.mobile.pausedMayInclude')}` : null}
        </Message>
      ) : null}
      {hasPlaces && removalsFailed ? (
        <Message tone="error">{t('directory.mobile.removalsFailed')}</Message>
      ) : null}
      {tooOld ? (
        <Message tone="error">
          {t(paused ? 'directory.mobile.tooOldPaused' : 'directory.mobile.tooOld', {
            days: HIDE_AFTER_DAYS,
          })}
        </Message>
      ) : null}
      {directory && !tooOld && isStale(directory, now) ? (
        <Message tone="error">{t('directory.mobile.stale')}</Message>
      ) : null}
      {hidden > 0 ? (
        <Message tone="info">
          {t(hasPlaces ? 'directory.mobile.someHidden' : 'directory.mobile.allHidden')}
        </Message>
      ) : null}
      {/* The notice and Back are shown at once, even while the saved list is slow to open. */}
      {state === 'loading' ? <ActivityIndicator /> : null}
      {state === 'refreshing' ? (
        <Message tone="info">{t('directory.mobile.refreshing')}</Message>
      ) : null}
      {state === 'ready' && failure ? (
        <Message tone="info">{t(`directory.mobile.failures.${failure}`)}</Message>
      ) : null}
      {state === 'ready' && failure && !tooOld ? (
        <Message tone="info">
          {!directory
            ? t(unreadable ? 'directory.mobile.unreadable' : 'directory.mobile.noCopy')
            : t(notSaved ? 'directory.mobile.unsavedCopy' : 'directory.mobile.savedCopy', {
                date: moment(directory.confirmedAt),
              })}
        </Message>
      ) : null}
      {directory && notSaved ? (
        <Message tone="error">{t('directory.mobile.notSaved')}</Message>
      ) : null}
      {state === 'ready' ? (
        <SecondaryButton label={t('directory.mobile.refresh')} onPress={() => void refresh()} />
      ) : null}

      {directory && !tooOld && !hasPlaces && hidden === 0 ? (
        // Only an empty list means "none": a list whose places were all removed for safety does not.
        <Message tone="info">
          {t(
            directory.facilities.length === 0
              ? 'directory.mobile.noFacilities'
              : 'directory.unavailable',
          )}
        </Message>
      ) : null}
      {hasPlaces ? (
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
          <Text className="text-base font-semibold text-ink-900">{t('register.form.region')}</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {REGIONS.map((r) => (
              <Choice
                key={r}
                label={t(`register.regions.${r}`)}
                selected={region === r}
                onPress={() => chooseRegion(r)}
              />
            ))}
          </View>
          <Text className="text-base font-semibold text-ink-900">{t('directory.town')}</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {TOWNS.filter((town) => town.region === region).map((town) => (
              <Choice
                key={town.id}
                label={town.name}
                selected={place?.id === town.id}
                onPress={() => chooseTown({ ...town, errorKm: ROUNDING_ERROR_KM })}
              />
            ))}
            <Choice
              label={t('directory.useLocation')}
              selected={place?.id === 'here'}
              onPress={() => setAsking(true)}
            />
          </View>
          <Text className="text-sm text-ink-600">{t('directory.otherTown')}</Text>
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
          {locating ? <Message tone="info">{t('directory.locating')}</Message> : null}
          {locationFailed ? <Message tone="error">{t('directory.locationFailed')}</Message> : null}
          {place ? <Message tone="info">{t('directory.callFirst')}</Message> : null}
          {place && service ? <Message tone="info">{t('directory.filterNotice')}</Message> : null}
        </>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-white">
      <FlatList
        data={results.slice(0, MAX_RESULTS)}
        keyExtractor={(f) => f.id}
        renderItem={({ item }) => (
          <FacilityRow
            facility={item}
            from={from}
            errorKm={place?.errorKm ?? ROUNDING_ERROR_KM}
            day={day}
            now={directory ? referenceTime(directory, now) : now}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          hasPlaces && place ? (
            <Text className="text-base text-ink-900">
              {t('directory.mobile.empty', { km: SEARCH_RADIUS_KM, from })}
            </Text>
          ) : undefined
        }
        ListFooterComponent={
          results.length > MAX_RESULTS ? (
            <Text className="text-base text-ink-900">
              {t('directory.mobile.more', { count: MAX_RESULTS })}
            </Text>
          ) : undefined
        }
        contentContainerClassName="px-6 pb-10 pt-4"
      />
    </SafeAreaView>
  );
}
