import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { appointmentIdOf, type OutboxItem } from '../lib/outbox';
import { CHANNEL, inCameroon } from './AppointmentCard';
import { Icon } from './Icon';
import { SecondaryButton } from './ui';

/** Sync reasons the apps can explain (sync.remedy.<CODE>); anything else is "not accepted". */
const KNOWN = new Set([
  'NOT_ALLOWED',
  'SLOT_TAKEN',
  'SLOT_UNAVAILABLE',
  'TOO_LATE',
  'TOO_MANY_REQUESTS',
  'PRICE_CHANGED',
  'PATIENT_BUSY',
  'IDEMPOTENCY_KEY_REUSED',
  'ID_EXISTS',
  'WRONG_DEVICE',
  'NOT_ACCEPTED',
]);

/**
 * Requests kept on the phone after a lost answer (decision 10). Dashed and amber, in words: never like a visit. A
 * waiting one cannot be removed (it may have arrived); a refused one can.
 */
export function KeptRequests({
  items,
  onDismiss,
}: {
  items: OutboxItem[];
  onDismiss: (appointmentId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  if (items.length === 0) return null;
  const when = (iso: string, options: Intl.DateTimeFormatOptions) =>
    inCameroon(iso, i18n.language, options);
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-xl font-extrabold text-brand-950">
        {t('mobile.app.outbox.title')}
      </Text>
      <Text className="text-sm text-ink-700">{t('mobile.app.outbox.intro')}</Text>
      {items.map((item) => {
        const s = item.slot;
        const what = `${
          item.forWho === null
            ? t('mobile.app.forMe')
            : t('mobile.app.forWho', { name: item.forWho })
        } · ${when(s.starts_at, { dateStyle: 'full', timeStyle: 'short' })}`;
        const refused = item.state === 'rejected';
        // Never looked at by the server (this phone revoked, or the account may not send): "not sent", not refused. The
        // first attempt may still have arrived, so the visits list is checked first.
        const notSent = refused && (item.reason?.startsWith('LOCAL_') ?? false);
        const code = item.reason && KNOWN.has(item.reason) ? item.reason : 'NOT_ACCEPTED';
        return (
          <View
            key={appointmentIdOf(item)}
            className={`gap-2 rounded-3xl border-2 border-dashed p-4 ${
              refused ? 'border-red-300 bg-red-50' : 'border-amber-400 bg-amber-50'
            }`}
          >
            <View className="flex-row items-center gap-2">
              <Icon name={refused ? 'alert' : 'clock'} size={18} color="#92400e" />
              <Text
                accessibilityLiveRegion="polite"
                className={`flex-1 text-sm font-bold ${refused ? 'text-red-900' : 'text-amber-900'}`}
              >
                {notSent
                  ? t('mobile.app.outbox.notSent')
                  : refused
                    ? t('mobile.app.outbox.refused')
                    : t('sync.label.notConfirmed')}
              </Text>
            </View>
            <Text className="text-base font-bold text-ink-900">{what}</Text>
            <View className="flex-row items-center gap-2">
              <Icon name={CHANNEL[s.channel]} size={16} color="#475569" />
              <Text className="flex-1 text-sm text-ink-700">
                {[
                  s.practitioner_name ?? t('scheduling.book.clinician'),
                  s.organization_name,
                  s.location_name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Text className="text-sm text-ink-700">
              {s.price_source === 'free_remote'
                ? `${t('scheduling.price.free')} · ${t('scheduling.price.freeSource')}`
                : s.price_xaf === null
                  ? t('scheduling.price.askFacility')
                  : `${t('scheduling.price.amount').replace(
                      '{amount}',
                      s.price_xaf.toLocaleString(i18n.language),
                    )} · ${
                      s.price_source === 'facility_approved' && s.price_updated_at
                        ? t('scheduling.price.source').replace(
                            '{date}',
                            when(s.price_updated_at, { dateStyle: 'medium' }),
                          )
                        : t('scheduling.price.noSource')
                    }`}
            </Text>
            <Text className="text-xs text-ink-600">
              {t('mobile.app.outbox.savedAt', {
                date: when(item.savedAt, { dateStyle: 'medium', timeStyle: 'short' }),
              })}
            </Text>
            {refused ? (
              <>
                <Text className="text-sm text-red-900">
                  {notSent ? t('mobile.app.outbox.notSentText') : t(`sync.remedy.${code}` as never)}
                </Text>
                <SecondaryButton
                  label={t('mobile.app.outbox.remove')}
                  accessibilityLabel={t('mobile.app.outbox.removeLabel', { what })}
                  onPress={() => onDismiss(appointmentIdOf(item))}
                />
              </>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
