import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { unlockMethod } from '../lib/idleLock';
import { BrandMark } from './BrandMark';

/**
 * Covers the app until the phone's own PIN, pattern or fingerprint confirms the CHW (Step 4.2). Fails closed: a phone
 * without a screen lock cannot open the app, because household data must not be readable by whoever holds the phone.
 */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { t } = useTranslation();
  const [noScreenLock, setNoScreenLock] = useState(false);

  const unlock = useCallback(async () => {
    const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => 0);
    if (unlockMethod(level) === 'none') {
      setNoScreenLock(true);
      return;
    }
    setNoScreenLock(false);
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('sync.lock.title'),
      disableDeviceFallback: false,
    }).catch(() => ({ success: false }));
    if (result.success) onUnlocked();
  }, [onUnlocked, t]);

  // Asked once when the screen appears (after the first render, so the screen is shown first).
  useEffect(() => {
    const timer = setTimeout(() => void unlock(), 0);
    return () => clearTimeout(timer);
  }, [unlock]);

  return (
    <SafeAreaView
      testID="chw-lock-screen"
      className="flex-1 items-center justify-center gap-6 bg-brand-100 px-6"
    >
      <BrandMark />
      <Text accessibilityRole="header" className="text-center text-2xl font-bold text-ink-900">
        {t('sync.lock.title')}
      </Text>
      {noScreenLock ? (
        <Text
          testID="chw-lock-no-screen-lock"
          accessibilityRole="alert"
          className="rounded-2xl bg-white px-4 py-3 text-center text-lg text-red-800"
        >
          {t('sync.lock.noScreenLock')}
        </Text>
      ) : null}
      <Pressable
        testID="chw-lock-unlock"
        accessibilityRole="button"
        onPress={() => void unlock()}
        className="min-h-12 justify-center rounded-xl bg-brand-600 px-6"
      >
        <Text className="text-lg font-semibold text-white">{t('sync.lock.unlock')}</Text>
      </Pressable>
    </SafeAreaView>
  );
}
