import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { unlockWithBiometrics, usesBiometrics, verifyPin } from '../lib/appLock';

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
    void usesBiometrics(userId).then(async (enabled) => {
      setBiometrics(enabled);
      const unlock = startUnlock();
      if (enabled && (await unlockWithBiometrics(t('mobile.auth.lock.biometricPrompt')))) unlock();
    });
  }, [userId, startUnlock, t]);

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
    <SafeAreaView className="flex-1 bg-white">
      <View className="gap-4 px-6 pt-16">
        <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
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
            onPress={() => {
              const unlock = startUnlock();
              void unlockWithBiometrics(t('mobile.auth.lock.biometricPrompt')).then(
                (ok) => ok && unlock(),
              );
            }}
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}
