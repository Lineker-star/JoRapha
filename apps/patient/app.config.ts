import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'JoRapha',
  slug: 'jorapha-patient',
  scheme: 'jorapha-patient',
  version: '0.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'cm.jorapha.patient',
    supportsTablet: false,
  },
  android: {
    package: 'cm.jorapha.patient',
    // Directory search needs only an approximate position (Step 2.4): precise location cannot even be requested.
    permissions: ['ACCESS_COARSE_LOCATION'],
    blockedPermissions: ['android.permission.ACCESS_FINE_LOCATION'],
  },
  plugins: [
    'expo-router',
    'expo-localization',
    'expo-secure-store',
    [
      'expo-location',
      {
        // iOS offers approximate location by default, and no unused prompt is declared. People can still turn on
        // precise location in the iOS settings, so the app always rounds too.
        isIosReducedAccuracyByDefault: true,
        locationFullAccuracyPermission: false,
        locationAlwaysPermission: false,
        locationAlwaysAndWhenInUsePermission: false,
        motionUsagePermission: false,
        locationWhenInUsePermission:
          'JoRapha utilise votre position approximative pour trier les structures de santé proches. Elle reste sur votre téléphone. / JoRapha uses your approximate location to sort nearby health facilities. It stays on your phone.',
      },
    ],
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          "JoRapha utilise Face ID pour verrouiller l'application. / JoRapha uses Face ID to lock the app.",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    // Public values only (publishable key), bundled into the app.
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
  },
};

export default config;
