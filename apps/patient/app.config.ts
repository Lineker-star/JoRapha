import type { ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest } from 'expo/config-plugins';

// Push on Android needs the Firebase file of the owner's project, kept in EAS as the file variable
// GOOGLE_SERVICES_JSON (docs/ops/mobile-release.md). Without it the app works and says that notices are not available.
const GOOGLE_SERVICES = process.env.GOOGLE_SERVICES_JSON;

// Public identifier of the EAS project @rektech/jorapha-patient (not a secret), linked by the owner with
// `npx eas-cli init` in apps/patient (docs/ops/mobile-release.md).
const EAS_PROJECT_ID = '2bc99098-7b56-4c3f-8012-a9a1620f0e24';

const config: ExpoConfig = {
  name: 'JoRapha',
  slug: 'jorapha-patient',
  scheme: 'jorapha-patient',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/images/icon.png',
  ios: {
    bundleIdentifier: 'cm.jorapha.patient',
    supportsTablet: true,
  },
  android: {
    // Mark inside the safe zone on a gradient layer; one-colour version for Android 13 themed icons
    // (drawn by scripts/app-launcher-icons.mjs).
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundImage: './assets/images/adaptive-background.png',
      monochromeImage: './assets/images/monochrome-icon.png',
      backgroundColor: '#38a9ec',
    },
    package: 'cm.jorapha.patient',
    // Nothing of this app goes to the phone's cloud backup (kept health recordings are not encrypted files).
    allowBackup: false,
    ...(GOOGLE_SERVICES ? { googleServicesFile: GOOGLE_SERVICES } : {}),
    // Directory search needs only an approximate position (Step 2.4): precise location cannot even be requested.
    permissions: ['ACCESS_COARSE_LOCATION'],
    // Health recordings are only played: the microphone is never asked for (expo-audio would add it by default).
    blockedPermissions: [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.RECORD_AUDIO',
      // Unused: the app keeps its files in its own storage and never draws over other apps.
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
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
    // Facility map on demand (Step 2.4). Precise location stays blocked above: the map never shows the person.
    '@maplibre/maplibre-react-native',
    // Approved health recordings (Step 5.5): played in the app only, never in the background or while recording.
    [
      'expo-audio',
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false,
      },
    ],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    ['expo-notifications', { icon: './assets/images/notification-icon.png', color: '#0277b5' }],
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
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
  owner: 'rektech',
};

// Firebase would otherwise contact Google for a token at the first start, before the person turns notices on.
export default withAndroidManifest(config, (c) => {
  AndroidConfig.Manifest.addMetaDataItemToMainApplication(
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults),
    'firebase_messaging_auto_init_enabled',
    'false',
  );
  return c;
});
