/**
 * Where the Android test build (.apk) of the patient app is downloaded from. The "Android test build" workflow
 * (.github/workflows/android-preview.yml) publishes it at this fixed address; NEXT_PUBLIC_ANDROID_APK_URL can point
 * elsewhere, and an empty value hides the download. Test builds hold synthetic data only (CLAUDE.md).
 */
export const DEFAULT_ANDROID_APK_URL =
  'https://github.com/Lineker-star/JoRapha/releases/download/android-preview/jorapha-patient.apk';

export function androidApkUrl(value = process.env.NEXT_PUBLIC_ANDROID_APK_URL): string | null {
  if (value === undefined) return DEFAULT_ANDROID_APK_URL;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  // Only an https address: never a script or a relative link.
  return /^https:\/\/[^\s"'<>]+$/.test(trimmed) ? trimmed : null;
}
