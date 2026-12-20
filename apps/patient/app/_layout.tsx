import '../global.css';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { I18nextProvider } from 'react-i18next';

import { UpdateGate } from '../src/components/UpdateGate';
import { i18n } from '../src/i18n';
import { AppSessionProvider } from '../src/lib/AppSession';

export default function RootLayout() {
  return (
    <I18nextProvider i18n={i18n}>
      <StatusBar style="dark" />
      <UpdateGate>
        {/* Above every route: all screens share one account and one lock. */}
        <AppSessionProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </AppSessionProvider>
      </UpdateGate>
    </I18nextProvider>
  );
}
