import { shownPacks, tooOldToShow } from '@jorapha/domain';
import { usePowerSync, useQuery } from '@powersync/react-native';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HEALTH_INFO_ROW, parseSavedHealthInfo, refreshHealthInfo } from '../lib/healthInfo';

/**
 * Health information approved by clinicians (Step 5.5), readable during a visit without a network: the copy saved in
 * the encrypted local database, with the time it was last checked, each pack's version and expiry and each item's
 * approval date. Opening the screen checks again when there is a connection. Recordings are not available in this app.
 */
export function HealthInfoScreen({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const db = usePowerSync();
  const language = i18n.language === 'en' ? 'en' : 'fr';
  const { data: rows } = useQuery<{ json: string }>(
    'SELECT json FROM reference_cache WHERE id = ?',
    [HEALTH_INFO_ROW],
  );
  const [checking, setChecking] = useState(true);
  const [checkFailed, setCheckFailed] = useState(false);
  // The moment the rules are applied at: after each check and every minute.
  const [now, setNow] = useState(() => Date.now());

  // Asks the server; the state changes only when the answer comes (the screen starts in "checking").
  const run = useCallback(
    () =>
      refreshHealthInfo(db)
        .catch(() => false)
        .then((saved) => {
          setCheckFailed(!saved);
          setChecking(false);
          setNow(Date.now());
        }),
    [db],
  );
  useEffect(() => {
    void run();
  }, [run]);
  // An item that expires while the screen is open goes within a minute.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const check = () => {
    setChecking(true);
    setCheckFailed(false);
    void run();
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  const info = parseSavedHealthInfo(rows[0]?.json);
  const old = info ? tooOldToShow(info, now) : false;
  const packs = info && !old ? shownPacks(info, now, language) : [];
  const locale = language === 'en' ? 'en-GB' : 'fr-FR';
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium', timeZone: 'Africa/Douala' });
  const moment = (iso: string) =>
    new Date(iso).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    });

  return (
    <SafeAreaView className="flex-1 bg-white">
      <ScrollView contentContainerClassName="gap-3 p-4">
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          className="min-h-12 justify-center self-start px-2"
        >
          <Text className="text-lg text-brand-700">{t('chw.health.back')}</Text>
        </Pressable>
        <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
          {t('content.packs.title')}
        </Text>
        <Text className="text-base text-ink-600">{t('content.packs.intro')}</Text>
        <Text className="rounded-lg bg-red-50 p-3 text-base text-red-900">
          {t('scheduling.book.emergency')}
        </Text>
        {checking ? <Text className="text-ink-600">{t('chw.health.checking')}</Text> : null}
        {info ? (
          <Text className="text-sm text-ink-600">
            {t(checkFailed ? 'mobile.app.health.savedCopy' : 'mobile.app.health.checkedAt', {
              date: moment(info.checked_at),
            })}
          </Text>
        ) : !checking ? (
          <Text className="rounded-lg bg-red-50 p-3 text-red-900">{t('chw.health.none')}</Text>
        ) : null}
        {checkFailed && !checking ? (
          <Pressable
            accessibilityRole="button"
            onPress={check}
            className="min-h-12 items-center justify-center rounded-xl border border-ink-200 px-5"
          >
            <Text className="text-base font-medium text-ink-900">{t('chw.health.retry')}</Text>
          </Pressable>
        ) : null}
        {old ? (
          <Text className="rounded-lg bg-red-50 p-3 text-red-900">{t('chw.health.tooOld')}</Text>
        ) : null}
        {info && !old && packs.length === 0 ? (
          <Text className="text-ink-600">{t('content.packs.none')}</Text>
        ) : null}
        {packs.map(({ pack, items }) => (
          <View key={pack.id} className="gap-3 rounded-xl border border-brand-100 bg-white p-4">
            <Text accessibilityRole="header" className="text-lg font-bold text-brand-950">
              {t('content.packs.heading').replace('{language}', t(`content.locale.${pack.locale}`))}
            </Text>
            <Text className="text-sm text-ink-600">
              {t('content.packs.meta')
                .replace('{version}', String(pack.version))
                .replace('{date}', day(pack.expires_at))}
            </Text>
            {pack.complete ? null : (
              <Text className="text-sm font-medium text-amber-900">
                {t('content.packs.incomplete')}
              </Text>
            )}
            {items.map((item) => (
              <View key={item.id} className="gap-1 border-t border-brand-100 pt-3">
                <Text className="text-lg font-semibold text-ink-900">{item.title}</Text>
                <Text className="text-sm text-ink-600">
                  {t('content.packs.approvedOn').replace('{date}', day(item.approved_on))}
                </Text>
                {item.body ? <Text className="text-lg text-ink-900">{item.body}</Text> : null}
                {item.kind === 'text' ? null : (
                  <Text className="text-sm text-ink-600">{t('chw.health.recording')}</Text>
                )}
              </View>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
