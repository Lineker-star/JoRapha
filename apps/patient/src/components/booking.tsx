import {
  type ClinicianCard as Clinician,
  initials,
  type Slot,
  SPECIALTIES,
  type Specialty,
} from '@jorapha/domain';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { CHANNEL, inCameroon } from './AppointmentCard';
import { BRAND, DEEP, Icon, type IconName } from './Icon';
import { Card } from './screen';
import { SecondaryButton } from './ui';

/** One choice among several, as a rounded button. */
export function Chip({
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
      className={`min-h-12 justify-center rounded-full border px-4 ${selected ? 'border-brand-400 bg-brand-400' : 'border-brand-200 bg-white'}`}
    >
      <Text className={`text-base text-brand-950 ${selected ? 'font-bold' : ''}`}>{label}</Text>
    </Pressable>
  );
}

/** A free time to tap. `withPlace`: the clinician works in several places, so the button says which one. */
export function TimeButton({
  slot,
  withDay,
  withPlace,
  onPress,
}: {
  slot: Pick<Slot, 'starts_at' | 'channel' | 'organization_name'>;
  withDay: boolean;
  withPlace: boolean;
  onPress: () => void;
}) {
  const { t, i18n } = useTranslation();
  const day = inCameroon(slot.starts_at, i18n.language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = inCameroon(slot.starts_at, i18n.language, { hour: '2-digit', minute: '2-digit' });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        day,
        time,
        t(`scheduling.channel.${slot.channel}`),
        withPlace ? slot.organization_name : null,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      className="min-h-16 w-[30%] flex-grow items-center justify-center rounded-2xl border border-brand-200 bg-brand-50 px-1 py-2 active:bg-brand-200"
    >
      {withDay ? <Text className="text-center text-xs text-ink-600">{day}</Text> : null}
      <View className="flex-row items-center gap-1">
        <Icon name={CHANNEL[slot.channel]} size={14} color={BRAND} />
        <Text className="text-base font-extrabold text-brand-950">{time}</Text>
      </View>
      {withPlace ? (
        <Text numberOfLines={2} className="text-center text-[11px] text-ink-600">
          {slot.organization_name}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** One clinician and their next free times. The specialty is declared, never called verified. */
export function ClinicianCard({
  clinician: c,
  onTime,
  onAll,
}: {
  clinician: Clinician;
  onTime: (slotId: string) => void;
  onAll: () => void;
}) {
  const { t } = useTranslation();
  const name = c.name ?? t('scheduling.book.clinician');
  const letters = initials(c.name);
  return (
    <Card>
      <View className="flex-row gap-4">
        <View className="h-14 w-14 items-center justify-center rounded-2xl bg-brand-200">
          {letters ? (
            <Text
              accessible={false}
              importantForAccessibility="no"
              className="text-lg font-extrabold text-brand-950"
            >
              {letters}
            </Text>
          ) : (
            <Icon name="stethoscope" size={28} color={DEEP} />
          )}
        </View>
        <View className="flex-1">
          <Text accessibilityRole="header" className="text-lg font-extrabold text-brand-950">
            {name}
          </Text>
          {c.specialties.length > 0 ? <Declared codes={c.specialties} /> : null}
          <Text className="text-sm text-ink-600">{c.facilities.join(' · ')}</Text>
        </View>
      </View>
      <Text className="text-sm font-bold text-ink-900">
        {t('scheduling.book.search.cards.soon')}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {c.soon.map((s) => (
          <TimeButton
            key={s.slot_id}
            slot={s}
            withDay
            withPlace={c.facilities.length > 1}
            onPress={() => onTime(s.slot_id)}
          />
        ))}
      </View>
      <SecondaryButton
        label={`${t('scheduling.book.search.cards.see')} (${c.count})`}
        accessibilityLabel={t('scheduling.book.search.cards.seeFor').replace('{name}', name)}
        onPress={onAll}
      />
    </Card>
  );
}

/** Texts shared with the website keep its placeholders, written {specialty}. */
function Declared({ codes }: { codes: readonly Specialty[] }) {
  const { t } = useTranslation();
  return (
    <Text className="text-sm text-ink-600">
      {t('scheduling.book.search.declared').replace(
        '{specialty}',
        codes.map((x) => t(`credentialing.specialties.${x}`)).join(', '),
      )}
    </Text>
  );
}

function Line({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <Icon name={icon} size={20} color={BRAND} />
      <View className="flex-1">{children}</View>
    </View>
  );
}

/** Everything about one free time before it is asked for, with the price, its source and its date (RULE-08). */
export function SlotDetails({ slot }: { slot: Slot }) {
  const { t, i18n } = useTranslation();
  const when = (iso: string, options: Intl.DateTimeFormatOptions) =>
    inCameroon(iso, i18n.language, options);
  const known = SPECIALTIES.find((code) => code === slot.specialty_code);
  return (
    <>
      <Text className="text-base text-ink-600">{when(slot.starts_at, { dateStyle: 'full' })}</Text>
      <Text className="text-3xl font-extrabold text-brand-950">
        {t('scheduling.book.range')
          .replace('{from}', when(slot.starts_at, { timeStyle: 'short' }))
          .replace('{to}', when(slot.ends_at, { timeStyle: 'short' }))}
      </Text>
      <Text className="text-sm text-ink-600">{t('mobile.app.booking.cameroonTime')}</Text>
      <Line icon="stethoscope">
        <Text className="text-base font-bold text-ink-900">
          {slot.practitioner_name ?? t('scheduling.book.clinician')}
        </Text>
        {known ? <Declared codes={[known]} /> : null}
      </Line>
      <Line icon="building">
        <Text className="text-base text-ink-900">
          {[slot.organization_name, slot.location_name].filter(Boolean).join(' · ')}
        </Text>
      </Line>
      <Line icon={CHANNEL[slot.channel]}>
        <Text className="text-base text-ink-900">{t(`scheduling.channel.${slot.channel}`)}</Text>
        {slot.connectivity !== 'none' ? (
          <Text className="text-sm text-ink-600">
            {t(`scheduling.connectivity.${slot.connectivity}`)}
          </Text>
        ) : null}
      </Line>
      <View className="gap-1 rounded-2xl bg-brand-50 p-4">
        <Text className="text-base font-bold text-ink-900">
          {slot.price_source === 'free_remote'
            ? t('scheduling.price.free')
            : slot.price_xaf === null
              ? t('scheduling.price.askFacility')
              : t('scheduling.price.amount').replace(
                  '{amount}',
                  slot.price_xaf.toLocaleString(i18n.language),
                )}
        </Text>
        <Text className="text-sm text-ink-600">
          {slot.price_source === 'free_remote'
            ? t('scheduling.price.freeSource')
            : slot.price_source === 'facility_approved' && slot.price_updated_at
              ? t('scheduling.price.source').replace(
                  '{date}',
                  when(slot.price_updated_at, { dateStyle: 'medium' }),
                )
              : t('scheduling.price.noSource')}
        </Text>
      </View>
    </>
  );
}
