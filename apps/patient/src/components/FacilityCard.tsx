import {
  cameroonDay,
  type Day,
  DAYS,
  distanceLabel,
  type FacilityType,
  hoursAreOld,
  type ListedFacility,
  SERVICE_TYPES,
  type ServiceType,
} from '@jorapha/domain';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, Text, View } from 'react-native';

import { BRAND, DEEP, Icon, type IconName } from './Icon';
import { PrimaryButton, SecondaryButton } from './ui';

/** The kind of place is told apart by its icon and words; the colour only helps. */
const TYPE: Record<FacilityType, { icon: IconName; tone: string }> = {
  hospital: { icon: 'building', tone: 'bg-brand-400' },
  health_centre: { icon: 'heart', tone: 'bg-brand-200' },
  clinic: { icon: 'stethoscope', tone: 'bg-brand-100' },
  laboratory: { icon: 'flask', tone: 'bg-gold-100' },
  pharmacy: { icon: 'pill', tone: 'bg-gold-400' },
};

export const SERVICE_ICON: Record<ServiceType, IconName> = {
  general_consultation: 'stethoscope',
  maternity: 'heart',
  vaccination: 'shield',
  laboratory: 'flask',
  pharmacy: 'pill',
  other: 'plus',
};

const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

/**
 * One facility, as on the website. Hours are never turned into "open now": they are what was declared, with their
 * source and date (RULE-08).
 */
export function FacilityCard({
  facility,
  from,
  errorKm,
  day,
  now,
  dayKnown,
}: {
  facility: ListedFacility;
  from: string;
  errorKm: number;
  day: (value: string) => string;
  now: number;
  /** False when the phone's clock went back: which day it is cannot be said, so no hours are called today's. */
  dayKnown: boolean;
}) {
  const { t } = useTranslation();
  const [showHours, setShowHours] = useState(false);
  const { hours, hours_updated_at: hoursUpdatedAt, hours_source: source, phone, name } = facility;
  const distance = distanceLabel(facility.distance_km, errorKm);
  const services = SERVICE_TYPES.filter((s) => facility.services.includes(s));
  const type = TYPE[facility.facility_type];
  const today = dayKnown ? cameroonDay(now) : null;
  const old = hoursUpdatedAt !== null && hoursAreOld(hoursUpdatedAt, now);
  const hoursOf = (d: Day) =>
    hours === null || hours === 'unavailable' || hours[d] === undefined
      ? t('directory.notGiven')
      : (hours[d] ?? t('directory.closed'));

  return (
    <View className="mb-4 flex-1 gap-3 rounded-3xl bg-white p-5" style={{ elevation: 2 }}>
      <View className="flex-row gap-4">
        <View className={`h-14 w-14 items-center justify-center rounded-2xl ${type.tone}`}>
          <Icon name={type.icon} size={28} color={DEEP} />
        </View>
        <View className="flex-1">
          <Text className="text-sm font-semibold text-brand-700">
            {t(`directory.types.${facility.facility_type}`)}
          </Text>
          <Text accessibilityRole="header" className="text-lg font-extrabold text-brand-950">
            {name}
          </Text>
          <Text className="text-sm text-ink-600">
            {[facility.address, facility.town, facility.region].filter(Boolean).join(', ')}
          </Text>
        </View>
      </View>

      <View className="flex-row gap-2">
        <Icon name="mapPin" size={18} color={BRAND} />
        <Text className="flex-1 text-sm text-ink-900">
          {distance.kind === 'under'
            ? t('directory.mobile.near', { km: distance.km, from })
            : t('directory.mobile.distance', { km: distance.km, error: distance.error, from })}
        </Text>
      </View>

      {services.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {services.map((s) => (
            <View
              key={s}
              className="flex-row items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5"
            >
              <Icon name={SERVICE_ICON[s]} size={14} color={BRAND} />
              <Text className="text-xs font-semibold text-brand-900">
                {t(`directory.services.${s}`)}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text className="text-sm text-ink-600">{t('directory.noServices')}</Text>
      )}

      {hours === 'unavailable' ? (
        <Text className="text-sm text-ink-600">{t('directory.hoursUnavailable')}</Text>
      ) : hours && hoursUpdatedAt && source ? (
        <View className="rounded-2xl bg-brand-50 px-4">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showHours }}
            onPress={() => setShowHours((shown) => !shown)}
            className="min-h-12 flex-row items-center gap-2 py-2"
          >
            <Icon name="clock" size={18} color={BRAND} />
            <View className="flex-1">
              {/* Shared with the website, whose placeholders are written {hours}. */}
              <Text className="text-sm font-semibold text-ink-900">
                {old || today === null
                  ? t('directory.hours')
                  : t('directory.web.todayListed').replace('{hours}', hoursOf(today))}
              </Text>
              {old ? (
                <Text className="text-sm text-amber-900">{t('directory.hoursOld')}</Text>
              ) : null}
              {/* Always in view with the hours themselves (RULE-08). */}
              <Text className="text-xs text-ink-600">
                {t('directory.mobile.hoursUpdated', {
                  date: day(hoursUpdatedAt),
                  source: t(`directory.sources.${source}`),
                })}
              </Text>
            </View>
            <View style={{ transform: [{ rotate: showHours ? '90deg' : '0deg' }] }}>
              <Icon name="chevronRight" size={18} color="#475569" />
            </View>
          </Pressable>
          {showHours ? (
            <View className="gap-1 border-t border-brand-100 py-3">
              {DAYS.map((d) => (
                <Text
                  key={d}
                  className={`text-sm text-ink-900 ${d === today ? 'font-extrabold' : ''}`}
                >
                  {t('directory.mobile.hoursLine', {
                    day: t(`directory.days.${d}`),
                    hours: hoursOf(d),
                  })}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <Text className="text-sm text-ink-600">{t('directory.noHours')}</Text>
      )}

      <View className="flex-row gap-2">
        <Icon name="badgeCheck" size={16} color={BRAND} />
        <Text className="flex-1 text-xs text-ink-600">
          {t('directory.mobile.lastVerified', {
            date: day(facility.last_verified_at),
            source: t(`directory.sources.${facility.last_verified_source}`),
          })}
        </Text>
      </View>

      <View className="mt-auto gap-2">
        {phone ? (
          <PrimaryButton
            icon="phone"
            label={`${t('directory.web.call')} ${phone}`}
            accessibilityLabel={`${t('directory.web.callName').replace('{name}', name)}, ${phone}`}
            onPress={() => open(`tel:${phone}`)}
          />
        ) : (
          <Text className="text-sm text-ink-600">{t('directory.noPhone')}</Text>
        )}
        {facility.lat !== undefined && facility.lng !== undefined ? (
          <SecondaryButton
            icon="mapPin"
            label={t('directory.web.directions')}
            accessibilityLabel={t('directory.web.directionsName').replace('{name}', name)}
            onPress={() =>
              open(
                `https://www.google.com/maps/dir/?api=1&destination=${facility.lat},${facility.lng}`,
              )
            }
          />
        ) : null}
      </View>
    </View>
  );
}
