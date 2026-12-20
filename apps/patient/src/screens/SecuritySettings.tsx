import { isAcceptablePin } from '@jorapha/domain';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Switch, Text, View } from 'react-native';

import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { biometricsAvailable, disableLock, enableLock, isLockEnabled } from '../lib/appLock';
import { loadOutbox } from '../lib/outboxStore';

/** App lock on/off (PIN, optional biometrics) and sign out. */
export function SecuritySettings({
  userId,
  onSignOut,
  onLockChanged,
  startAccountCheck,
}: {
  /** The lock of this account. */
  userId: string;
  onSignOut: () => void;
  onLockChanged: (enabled: boolean) => void;
  /** Call when a change starts: a sign-out meanwhile cancels it. */
  startAccountCheck: () => () => boolean;
}) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [canBiometrics, setCanBiometrics] = useState(false);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [biometrics, setBiometrics] = useState(false);
  const [error, setError] = useState<'weakPin' | 'pinMismatch' | 'notChanged' | null>(null);
  /** Booking requests still waiting for an answer: signing out removes them from this phone, so it is said first. */
  const [waiting, setWaiting] = useState<number | null>(null);
  const askSignOut = () => {
    loadOutbox(userId).then(
      (items) => {
        const n = items.filter((i) => i.state === 'waiting').length;
        if (n > 0) setWaiting(n);
        else onSignOut();
      },
      () => onSignOut(),
    );
  };

  const [busy, setBusy] = useState(false);
  // A failed read of the lock state is said, with a retry, instead of leaving the section empty.
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    isLockEnabled(userId).then(
      (on) => {
        setReadFailed(false);
        setEnabled(on);
      },
      () => setReadFailed(true),
    );
    biometricsAvailable().then(setCanBiometrics, () => setCanBiometrics(false));
  }, [userId, attempt]);

  async function turnOn() {
    if (!isAcceptablePin(pin)) return setError('weakPin');
    if (pin !== confirm) return setError('pinMismatch');
    if (busy) return;
    const sameAccount = startAccountCheck();
    setBusy(true);
    setError(null);
    try {
      const result = await enableLock(userId, pin, biometrics && canBiometrics, sameAccount);
      if (!sameAccount() || (result !== 'enabled' && result !== 'already-on')) return;
      setPin('');
      setConfirm('');
      setEnabled(true);
      onLockChanged(true);
    } catch {
      setError('notChanged');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    const sameAccount = startAccountCheck();
    try {
      if (!(await disableLock(userId, sameAccount)) || !sameAccount()) return;
      setEnabled(false);
      onLockChanged(false);
    } catch {
      setError('notChanged');
    }
  }

  return (
    <View className="gap-3 rounded-xl border border-ink-200 p-4">
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink-900">
        {t('mobile.auth.settings.title')}
      </Text>
      {readFailed && enabled === null ? (
        <>
          <Message tone="error">{t('mobile.auth.settings.readFailed')}</Message>
          <SecondaryButton
            label={t('common.error.retry')}
            onPress={() => setAttempt((n) => n + 1)}
          />
        </>
      ) : null}
      {enabled ? (
        <>
          <Text className="text-ink-600">{t('mobile.auth.settings.lockOn')}</Text>
          <SecondaryButton
            label={t('mobile.auth.settings.disable')}
            onPress={() => void turnOff()}
          />
          {error ? <Message tone="error">{t(`mobile.auth.settings.${error}`)}</Message> : null}
        </>
      ) : enabled === false ? (
        <>
          <Text className="text-ink-600">{t('mobile.auth.settings.lockOff')}</Text>
          <Field
            label={t('mobile.auth.settings.choosePin')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            value={pin}
            onChangeText={setPin}
          />
          <Field
            label={t('mobile.auth.settings.confirmPin')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            value={confirm}
            onChangeText={setConfirm}
          />
          {canBiometrics ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: biometrics }}
              onPress={() => setBiometrics(!biometrics)}
              className="min-h-12 flex-row items-center justify-between"
            >
              <Text className="flex-1 text-ink-900">{t('mobile.auth.settings.biometrics')}</Text>
              <Switch value={biometrics} onValueChange={setBiometrics} />
            </Pressable>
          ) : null}
          {error ? <Message tone="error">{t(`mobile.auth.settings.${error}`)}</Message> : null}
          <PrimaryButton
            label={t('mobile.auth.settings.enable')}
            onPress={() => void turnOn()}
            disabled={busy}
          />
        </>
      ) : null}
      {waiting !== null ? (
        <View className="gap-3">
          <Message tone="error">
            {t('mobile.app.outbox.signOutWarning', { count: waiting })}
          </Message>
          <PrimaryButton label={t('mobile.app.outbox.signOutAnyway')} onPress={onSignOut} />
          <SecondaryButton label={t('mobile.app.staySignedIn')} onPress={() => setWaiting(null)} />
        </View>
      ) : (
        <SecondaryButton label={t('mobile.auth.settings.signOut')} onPress={askSignOut} />
      )}
    </View>
  );
}
