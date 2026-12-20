import { appVersionPolicySchema, isBelowMinimum } from '@jorapha/domain';
import Constants from 'expo-constants';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SITE_URL } from '../config';
import { useAppSession } from '../lib/AppSession';
import { supabase } from '../lib/supabase';
import { Message, PrimaryButton, SecondaryButton } from './ui';

/** The lowest version still supported, or null when it cannot be read now (then nothing is blocked). */
async function readMinimum(): Promise<string | null> {
  try {
    // The client gives up on a stalled connection (createFetch with REQUEST_TIMEOUT_MS).
    const { data, error } = await supabase
      .schema('api')
      .rpc('app_version_policy', { p_app: 'patient' });
    const policy = error ? null : appVersionPolicySchema.safeParse(data);
    return policy?.success ? policy.data.minimum_version : null;
  } catch {
    return null;
  }
}

/**
 * Playbook 13.2: when this version of the app can no longer work with the server, "Please update" is drawn over
 * the app. The app below stays mounted: nothing is deleted or unmounted, a form being filled in is kept, and a
 * sign-out the server ends is still handled (AppSessionProvider keeps listening). Checked at start and each time the
 * app comes back; without a connection the app is never blocked. The server re-checks every write regardless.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { userId, signOut, signOutState } = useAppSession();
  const [minimum, setMinimum] = useState<string | null>(null);
  const check = useCallback(() => {
    void readMinimum().then((m) => {
      // A failed check keeps the last answer: going offline does not lift a known block.
      if (m !== null) setMinimum(m);
    });
  }, []);
  useEffect(() => {
    check();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => subscription.remove();
  }, [check]);

  const version = Constants.expoConfig?.version ?? null;
  // While a sign-out runs or has failed, the app below shows its own screen for it.
  const blocked = isBelowMinimum(version, minimum) && signOutState === null;
  return (
    <>
      {children}
      {blocked ? (
        <SafeAreaView
          style={StyleSheet.absoluteFill}
          className="justify-center gap-4 bg-white px-6"
        >
          <View accessibilityLiveRegion="polite" className="gap-3">
            <Text accessibilityRole="header" className="text-2xl font-extrabold text-brand-950">
              {t('mobile.update.title')}
            </Text>
            <Text className="text-base text-ink-900">{t('mobile.update.text')}</Text>
            <Message tone="info">{t('mobile.update.dataKept')}</Message>
            <Text className="text-sm text-ink-600">
              {t('mobile.update.versions', { current: version ?? '?', minimum: minimum ?? '?' })}
            </Text>
          </View>
          <PrimaryButton
            label={t('mobile.update.open')}
            onPress={() => void Linking.openURL(SITE_URL)}
          />
          <SecondaryButton label={t('mobile.update.checkAgain')} onPress={check} />
          {typeof userId === 'string' ? (
            <SecondaryButton label={t('mobile.auth.settings.signOut')} onPress={signOut} />
          ) : null}
        </SafeAreaView>
      ) : null}
    </>
  );
}
