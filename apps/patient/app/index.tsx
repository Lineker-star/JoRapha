import { shouldLock } from '@jorapha/domain';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { disableLock, isLockEnabled } from '../src/lib/appLock';
import { registerDevice } from '../src/lib/device';
import { readStoredUserId, supabase } from '../src/lib/supabase';
import { PrimaryButton } from '../src/components/ui';
import { DirectoryScreen } from '../src/screens/DirectoryScreen';
import { LockScreen } from '../src/screens/LockScreen';
import { SecuritySettings } from '../src/screens/SecuritySettings';
import { SignInScreen } from '../src/screens/SignInScreen';

const helloImage = require('../assets/images/hello.webp');

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const { linkError } = useLocalSearchParams<{ linkError?: string }>();
  // "Signed in" comes from the session stored on the phone (works offline); SIGNED_OUT clears it.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [locked, setLockedState] = useState<boolean | null>(null);
  // Same value, readable at once: React may unmount the screen a little after the lock decision, and nothing may
  // start in between. Locked until decided.
  const lockedNow = useRef(true);
  const setLocked = useCallback((value: boolean) => {
    lockedNow.current = value;
    setLockedState(value);
  }, []);
  const isUnlocked = useCallback(
    () => !lockedNow.current && AppState.currentState === 'active',
    [],
  );
  const authEventSeen = useRef(false);
  const backgroundedAt = useRef<number | null>(null);
  // Cached "lock on" so the re-lock decision is synchronous when the app comes back (no flash of data).
  const lockEnabled = useRef(false);
  // Covers the screen while the app is not in the foreground and the lock is on (app switcher, calls…).
  const [covered, setCovered] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);

  useEffect(() => {
    void readStoredUserId().then((id) => {
      if (!authEventSeen.current) setUserId(id);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'INITIAL_SESSION') authEventSeen.current = true;
      if (event === 'SIGNED_OUT') {
        setUserId(null);
        setShowDirectory(false);
      } else if (session) setUserId(session.user.id);
      // First sign-in on this install registers it (unit of revocation); best effort, retried next sign-in.
      if (event === 'SIGNED_IN') void registerDevice().catch(() => undefined);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const applyLockSetting = useCallback((enabled: boolean) => {
    lockEnabled.current = enabled;
    // With the lock on, no screenshots and no recent-apps preview of health data (Android FLAG_SECURE).
    void (
      enabled ? ScreenCapture.preventScreenCaptureAsync() : ScreenCapture.allowScreenCaptureAsync()
    ).catch(() => undefined);
    // iOS also has its own cover for the app switcher, which does not wait for JavaScript. It fades in, so the
    // app's opaque cover stays. Check both on a phone.
    if (Platform.OS === 'ios') {
      void (
        enabled
          ? ScreenCapture.enableAppSwitcherProtectionAsync(1)
          : ScreenCapture.disableAppSwitcherProtectionAsync()
      ).catch(() => undefined);
    }
  }, []);

  // Cold start: lock if the app lock is on.
  useEffect(() => {
    if (!userId) return;
    void isLockEnabled().then((enabled) => {
      applyLockSetting(enabled);
      setLocked(shouldLock(enabled, null, Date.now()));
    });
  }, [userId, applyLockSetting, setLocked]);

  // Coming back after a while in the background: lock again, synchronously, before anything is shown.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        backgroundedAt.current ??= Date.now();
        setCovered(lockEnabled.current);
        return;
      }
      const at = backgroundedAt.current;
      backgroundedAt.current = null;
      if (at !== null && shouldLock(lockEnabled.current, at, Date.now())) setLocked(true);
      setCovered(false);
    });
    return () => subscription.remove();
  }, [setLocked]);

  // Sign out FIRST, then remove the lock (security review): an interruption never leaves a session unlocked.
  const signOut = useCallback(() => {
    void supabase.auth
      .signOut({ scope: 'local' })
      .catch(() => undefined)
      .finally(() => {
        void disableLock()
          .then(() => applyLockSetting(false))
          .catch(() => undefined);
      });
  }, [applyLockSetting]);
  const unlock = useCallback(() => setLocked(false), [setLocked]);

  if (userId === undefined || (userId && locked === null)) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator />
      </View>
    );
  }
  if (!userId) return <SignInScreen linkError={linkError === '1'} />;
  if (locked) return <LockScreen onUnlocked={unlock} onTooManyAttempts={signOut} />;
  const nextLanguage = i18n.language === 'fr' ? 'en' : 'fr';
  const content = showDirectory ? (
    <DirectoryScreen onBack={() => setShowDirectory(false)} isUnlocked={isUnlocked} />
  ) : (
    <SafeAreaView className="flex-1 bg-white">
      <ScrollView contentContainerClassName="pb-10">
        <Image
          source={helloImage}
          accessibilityLabel={t('mobile.patient.imageAlt')}
          contentFit="cover"
          style={{ width: '100%', aspectRatio: 3 / 2 }}
        />
        <View className="gap-4 px-6 pt-6">
          <Text className="text-sm font-semibold uppercase tracking-widest text-brand-700">
            {t('common.appName')}
          </Text>
          <Text accessibilityRole="header" className="text-3xl font-bold text-ink-900">
            {t('mobile.patient.title')}
          </Text>
          <Text className="text-lg leading-7 text-ink-600">{t('mobile.patient.body')}</Text>
          <PrimaryButton label={t('directory.title')} onPress={() => setShowDirectory(true)} />
          <SecuritySettings onSignOut={signOut} onLockChanged={applyLockSetting} />
          <Pressable
            accessibilityRole="button"
            onPress={() => void i18n.changeLanguage(nextLanguage)}
            className="mt-2 min-h-12 items-center justify-center rounded-xl bg-brand-600 px-5 active:bg-brand-700"
          >
            <Text className="text-base font-semibold text-white">{t('mobile.switchLanguage')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );

  // Not in the foreground (app switcher, permission prompt, call…) with the lock on: an opaque cover hides the
  // screen from sight, touch and screen readers until the lock decision is made. The screen stays mounted under it,
  // so a permission prompt does not lose a search; a real lock or sign-out (above) unmounts it.
  return (
    <View className="flex-1 bg-white">
      <View
        className="flex-1"
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        pointerEvents={covered ? 'none' : 'auto'}
      >
        {content}
      </View>
      {covered ? <View className="absolute inset-0 bg-white" /> : null}
    </View>
  );
}
