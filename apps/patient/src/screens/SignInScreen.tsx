import { normalizeCameroonPhone } from '@jorapha/domain';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmergencyLine } from '../components/screen';
import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { AUTH_CALLBACK_URL } from '../config';
import { supabase } from '../lib/supabase';

const logo = require('../../assets/images/icon.png');

type ErrorKey = 'invalidPhone' | 'invalidEmail' | 'invalidCode' | 'tryAgain' | 'linkInvalid';

/**
 * Patient sign-in (Step 2.1): SMS code to a Cameroon number, or an e-mail link that opens the app
 * (jorapha-patient://auth/callback). Answers never reveal whether an account exists.
 */
export function SignInScreen({
  linkFailed,
  onAction,
  onOpenDirectory,
}: {
  /** The last e-mail link did not work. */
  linkFailed: boolean;
  /** The person did something else: that message is no longer needed. */
  onAction: () => void;
  /** The public facility directory, without an account and offline (owner decision, 2026-12-01). */
  onOpenDirectory: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ownError, setOwnError] = useState<ErrorKey | null>(null);
  const error = linkFailed ? 'linkInvalid' : ownError;
  const setError = (next: ErrorKey | null) => {
    onAction();
    setOwnError(next);
  };

  async function sendCode() {
    const normalized = normalizeCameroonPhone(phoneInput);
    if (!normalized) return setError('invalidPhone');
    setBusy(true);
    setError(null);
    const { error: otpError } = await supabase.auth.signInWithOtp({ phone: normalized });
    setBusy(false);
    if (otpError) return setError('tryAgain');
    setPhone(normalized);
  }

  async function verifyCode() {
    if (!phone || !/^\d{6}$/.test(code.trim())) return setError('invalidCode');
    setBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      phone,
      token: code.trim(),
      type: 'sms',
    });
    setBusy(false);
    if (verifyError) setError('invalidCode');
    // Success: onAuthStateChange in app/index.tsx shows the app.
  }

  async function sendLink() {
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError('invalidEmail');
    setBusy(true);
    setError(null);
    let status: number | undefined;
    let failed = false;
    try {
      const { error: linkError } = await supabase.auth.signInWithOtp({
        email: value,
        options: { emailRedirectTo: AUTH_CALLBACK_URL },
      });
      failed = linkError !== null;
      status = linkError?.status;
    } catch {
      failed = true;
    }
    setBusy(false);
    // No connection or too many requests: nothing was sent, so say so. Every other answer gets the same reply
    // whether or not the address has an account.
    if (failed && (!status || status === 429)) return setError('tryAgain');
    setLinkSent(true);
  }

  const tab = (value: 'phone' | 'email', label: string) => (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: mode === value }}
      onPress={() => {
        setMode(value);
        setError(null);
      }}
      className={`min-h-12 flex-1 items-center justify-center rounded-xl ${mode === value ? 'bg-white' : ''}`}
    >
      <Text
        className={mode === value ? 'font-bold text-brand-950' : 'font-semibold text-brand-900'}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-brand-200">
      <ScrollView
        className="bg-brand-50"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pb-10"
      >
        <View className="items-center gap-3 rounded-b-[40px] bg-brand-200 px-6 pb-8 pt-8">
          <Image
            source={logo as number}
            accessible={false}
            style={{ width: 88, height: 88, borderRadius: 24 }}
          />
          <Text
            accessibilityRole="header"
            className="text-center text-3xl font-extrabold text-brand-950"
          >
            {t('mobile.auth.signIn.title')}
          </Text>
          <Text className="max-w-md text-center text-base text-brand-900">
            {t('mobile.auth.signIn.intro')}
          </Text>
        </View>
        <View className="w-full max-w-lg gap-4 self-center px-6 pt-6">
          <Text className="text-sm text-ink-600">{t('mobile.auth.signIn.needsNetwork')}</Text>
          <View accessibilityRole="tablist" className="flex-row rounded-2xl bg-brand-100 p-1">
            {tab('phone', t('mobile.auth.signIn.byPhone'))}
            {tab('email', t('mobile.auth.signIn.byEmail'))}
          </View>

          {mode === 'phone' && !phone ? (
            <>
              <Field
                label={t('mobile.auth.signIn.phone')}
                keyboardType="phone-pad"
                autoComplete="tel"
                value={phoneInput}
                onChangeText={setPhoneInput}
              />
              <Text className="text-sm text-ink-600">{t('mobile.auth.signIn.phoneHint')}</Text>
              <PrimaryButton
                label={t('mobile.auth.signIn.sendCode')}
                onPress={() => void sendCode()}
                disabled={busy}
              />
            </>
          ) : null}

          {mode === 'phone' && phone ? (
            <>
              <Message tone="info">{t('mobile.auth.signIn.codeSent')}</Message>
              <Field
                label={t('mobile.auth.signIn.code')}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                maxLength={6}
                value={code}
                onChangeText={setCode}
              />
              <PrimaryButton
                label={t('mobile.auth.signIn.verify')}
                onPress={() => void verifyCode()}
                disabled={busy}
              />
              <SecondaryButton
                label={t('mobile.auth.signIn.changeNumber')}
                onPress={() => {
                  setPhone(null);
                  setCode('');
                }}
              />
            </>
          ) : null}

          {mode === 'email' && !linkSent ? (
            <>
              <Field
                label={t('mobile.auth.signIn.email')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
              />
              <PrimaryButton
                label={t('mobile.auth.signIn.sendLink')}
                onPress={() => void sendLink()}
                disabled={busy}
              />
            </>
          ) : null}
          {mode === 'email' && linkSent ? (
            <Message tone="info">{t('mobile.auth.signIn.linkSent')}</Message>
          ) : null}

          {error ? <Message tone="error">{t(`mobile.auth.errors.${error}`)}</Message> : null}

          <SecondaryButton icon="mapPin" label={t('directory.title')} onPress={onOpenDirectory} />
          <SecondaryButton
            label={t('mobile.switchLanguage')}
            onPress={() => void i18n.changeLanguage(i18n.language === 'fr' ? 'en' : 'fr')}
          />
          <EmergencyLine />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
