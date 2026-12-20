import { appVersionPolicySchema, isBelowMinimum } from '@jorapha/domain';
import Constants from 'expo-constants';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SITE_URL } from '../config';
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
 * Playbook 13.2: when this version of the app can no longer work with the server, "Please update" is shown instead
 * of the app. Nothing on the phone is deleted: requests not yet sent stay encrypted and the new version sends them.
 * Checked at start and each time the app comes back; without a connection the app is never blocked.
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
  if (!isBelowMinimum(version, minimum)) return children;
  return (
    <SafeAreaView className="flex-1 justify-center gap-4 bg-white px-6">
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
    </SafeAreaView>
  );
}
