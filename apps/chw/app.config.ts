import type { ExpoConfig } from 'expo/config';

// Public values only (no secrets). Set them in apps/chw/.env.local for local builds, and as EAS environment
// variables for cloud builds. See apps/chw/.env.example.
const config: ExpoConfig = {
  name: 'JoRapha ASC',
  slug: 'jorapha-chw',
  scheme: 'jorapha-chw',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/images/icon.png',
  ios: {
    bundleIdentifier: 'cm.jorapha.chw',
    supportsTablet: false,
  },
  android: {
    // Mark inside the safe zone on a gradient layer; one-colour version for Android 13 themed icons
    // (drawn by scripts/app-launcher-icons.mjs).
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundImage: './assets/images/adaptive-background.png',
      monochromeImage: './assets/images/monochrome-icon.png',
      backgroundColor: '#e8b23a',
    },
    package: 'cm.jorapha.chw',
    // Nothing of this app goes to the phone's cloud backup (threat model: a stolen or handed-over CHW phone).
    allowBackup: false,
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
  },
  plugins: [
    './plugins/withNoDataExtraction.js',
    'expo-router',
    // Branded launch screen (Android and iOS) instead of a blank one while the app starts.
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 160,
        resizeMode: 'contain',
        backgroundColor: '#e0f2fe',
      },
    ],
    'expo-localization',
    'expo-secure-store',
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          "JoRapha ASC utilise Face ID pour verrouiller l'application. / JoRapha CHW uses Face ID to lock the app.",
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'JoRapha ASC enregistre la position du ménage que vous visitez. / JoRapha ASC records the position of the household you visit.',
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    powersyncUrl: process.env.EXPO_PUBLIC_POWERSYNC_URL ?? '',
    // Public identifier of the EAS project (@rektech/jorapha-chw); not a secret.
    eas: { projectId: 'd3481190-2f13-445d-ace0-e37d46beb30e' },
  },
  owner: 'rektech',
};

export default config;
