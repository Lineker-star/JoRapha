import { appVersionPolicySchema, isBelowMinimum } from '@jorapha/domain';
import Constants from 'expo-constants';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';

/** The lowest version still supported, or null when it cannot be read now (then nothing is blocked). */
async function readMinimum(): Promise<string | null> {
  try {
    // The client gives up after 20 s on a stalled connection (fetchWithTimeout).
    const { data, error } = await supabase
      .schema('api')
      .rpc('app_version_policy', { p_app: 'chw' });
    const policy = error ? null : appVersionPolicySchema.safeParse(data);
    return policy?.success ? policy.data.minimum_version : null;
  } catch {
    return null;
  }
}

/**
 * Playbook 13.2: when this version of the app can no longer work with the server, "Please update" is drawn over
 * the app. The app below stays mounted: a visit being filled in is kept, and the device-revocation check and the
 * wipe it triggers keep running. Nothing is deleted. Checked at start and each time the app comes back; without a
 * connection nothing is blocked. The server re-checks every write regardless.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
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
  return (
    <>
      {children}
      {isBelowMinimum(version, minimum) ? (
        <SafeAreaView
          style={StyleSheet.absoluteFill}
          className="justify-center gap-4 bg-white px-6"
        >
          <View accessibilityLiveRegion="polite" className="gap-3">
            <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
              {t('mobile.update.title')}
            </Text>
            <Text className="text-lg text-ink-900">{t('mobile.update.text')}</Text>
            <Text className="rounded-lg bg-brand-50 p-3 text-lg text-brand-900">
              {t('mobile.update.dataKeptChw')}
            </Text>
            <Text className="text-lg text-ink-900">{t('mobile.update.askSupervisor')}</Text>
            <Text className="text-sm text-ink-600">
              {t('mobile.update.versions', { current: version ?? '?', minimum: minimum ?? '?' })}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={check}
            className="min-h-12 items-center justify-center rounded-xl border border-ink-200 px-5"
          >
            <Text className="text-base font-medium text-ink-900">
              {t('mobile.update.checkAgain')}
            </Text>
          </Pressable>
        </SafeAreaView>
      ) : null}
    </>
  );
}
