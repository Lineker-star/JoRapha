import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DEEP, Icon } from '../components/Icon';
import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { mustSignInAgain, unlockWithBiometrics, usesBiometrics, verifyPin } from '../lib/appLock';

/** Shown at start-up and after a while in the background when the app lock is on. */
export function LockScreen({
  userId,
  startUnlock,
  startSignOut,
}: {
  /** The lock of this account. */
  userId: string;
  /** Call when an attempt starts, then call its answer when it succeeds: a late success changes nothing. */
  startUnlock: () => () => boolean;
  /** The same for the forced sign-out. It depends on the account only: a new lock must not cancel it. */
  startSignOut: () => () => void;
}) {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<'wrongPin' | 'unreadable' | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometrics, setBiometrics] = useState(false);

  useEffect(() => {
    let open = true;
    // Both belong to this account, from before the first wait.
    const unlock = startUnlock();
    const forceSignOut = startSignOut();
    void (async () => {
      // The limit was reached before the app was closed: no more attempts, only the sign-out.
      if (await mustSignInAgain(userId)) return forceSignOut();
      const enabled = await usesBiometrics(userId);
      if (!open) return;
      setBiometrics(enabled);
      if (!enabled) return;
      const result = await unlockWithBiometrics(
        userId,
        t('mobile.auth.lock.biometricPrompt'),
        () => open,
      );
      if (result === 'ok') unlock();
      else if (result === 'too-many') forceSignOut();
    })().catch(() => {
      if (open) setError('unreadable'); // still locked
    });
    return () => {
      open = false;
    };
  }, [userId, startUnlock, startSignOut, t]);

  async function askBiometrics() {
    const unlock = startUnlock();
    const forceSignOut = startSignOut();
    try {
      const result = await unlockWithBiometrics(
        userId,
        t('mobile.auth.lock.biometricPrompt'),
        () => true,
      );
      if (result === 'ok') unlock();
      else if (result === 'too-many') forceSignOut();
    } catch {
      setError('unreadable'); // still locked
    }
  }

  async function submit() {
    if (busy) return;
    const unlock = startUnlock();
    const forceSignOut = startSignOut();
    setBusy(true);
    setError(null);
    try {
      const result = await verifyPin(userId, pin);
      setPin('');
      if (result === 'ok') unlock();
      else if (result === 'too-many') forceSignOut();
      else setError('wrongPin');
    } catch {
      setError('unreadable'); // still locked
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-brand-100">
      <View className="w-full max-w-md gap-4 self-center px-6 pt-16">
        <View className="h-20 w-20 items-center justify-center self-center rounded-3xl bg-white">
          <Icon name="lock" size={36} color={DEEP} />
        </View>
        <Text
          accessibilityRole="header"
          className="text-center text-2xl font-extrabold text-brand-950"
        >
          {t('mobile.auth.lock.title')}
        </Text>
        <Field
          label={t('mobile.auth.lock.enterPin')}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={6}
          value={pin}
          onChangeText={setPin}
        />
        {error ? <Message tone="error">{t(`mobile.auth.lock.${error}`)}</Message> : null}
        <PrimaryButton
          label={t('mobile.auth.lock.unlock')}
          onPress={() => void submit()}
          disabled={busy}
        />
        {biometrics ? (
          <SecondaryButton
            label={t('mobile.auth.lock.useBiometrics')}
            onPress={() => void askBiometrics()}
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}
