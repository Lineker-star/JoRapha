import '../src/metrics';
import '../global.css';

import { Stack } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';

import { i18n } from '../src/i18n';
import { UpdateGate } from '../src/screens/UpdateGate';

export default function RootLayout() {
  // Every screen of this app can show households or visits: no screenshots, screen recording or recent-apps
  // preview, ever (Android FLAG_SECURE; playbook 12.1, threat model D1; checked by phone-test-checklist 29d–29f).
  // Unlike the patient app, there is no setting to turn it off. The pilot is Android: an iPhone build would also
  // need enableAppSwitcherProtectionAsync for the app-switcher snapshot.
  useEffect(() => {
    // A dev client built before this module would run without the block: leave a step code (no data) in the log.
    ScreenCapture.preventScreenCaptureAsync('chw-app').catch(() =>
      console.warn('[security] screen_capture_block_failed'),
    );
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <StatusBar style="dark" />
      <UpdateGate>
        <Stack screenOptions={{ headerShown: false }} />
      </UpdateGate>
    </I18nextProvider>
  );
}
