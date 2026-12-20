import '../src/metrics';
import '../global.css';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { I18nextProvider } from 'react-i18next';

import { i18n } from '../src/i18n';
import { UpdateGate } from '../src/screens/UpdateGate';

export default function RootLayout() {
  return (
    <I18nextProvider i18n={i18n}>
      <StatusBar style="dark" />
      <UpdateGate>
        <Stack screenOptions={{ headerShown: false }} />
      </UpdateGate>
    </I18nextProvider>
  );
}
