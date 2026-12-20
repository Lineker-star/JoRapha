import { describe, expect, it } from 'vitest';

// The rules live in the repository's scripts (used by the Android build workflows); tested here with the app they
// protect.
type Check = { ok: boolean; permissions: string[]; problem: string | null };
type Rules = {
  parsePermissions: (text: string) => string[];
  checkPermissions: (app: string, text: string) => Check;
};
const script = new URL('../../../../scripts/android-permissions.mjs', import.meta.url).href;
const { parsePermissions, checkPermissions } = (await import(script)) as Rules;

const apkDump = `package: cm.jorapha.patient
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.ACCESS_COARSE_LOCATION'
permission: cm.jorapha.patient.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
uses-permission: name='cm.jorapha.patient.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'
`;

const aabTree = (extra = '') => `N: android=http://schemas.android.com/apk/res/android (line=2)
  E: manifest (line=2)
    A: http://schemas.android.com/apk/res/android:versionCode(0x0101021b)=12
    E: uses-permission (line=10)
      A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.INTERNET" (Raw: "android.permission.INTERNET")
    E: uses-permission (line=11)
      A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.ACCESS_COARSE_LOCATION" (Raw: "android.permission.ACCESS_COARSE_LOCATION")
${extra}    E: application (line=20)
      E: service (line=30)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.work.impl.background.systemjob.SystemJobService" (Raw: "androidx.work.impl.background.systemjob.SystemJobService")
        A: http://schemas.android.com/apk/res/android:permission(0x01010006)="android.permission.BIND_JOB_SERVICE" (Raw: "android.permission.BIND_JOB_SERVICE")
`;

describe('Android permission check', () => {
  it('reads the .apk dump', () => {
    expect(parsePermissions(apkDump)).toEqual([
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.INTERNET',
      'cm.jorapha.patient.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
    ]);
  });

  it('reads only uses-permission elements of the .aab manifest, not a service protection or a component name', () => {
    expect(parsePermissions(aabTree())).toEqual([
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.INTERNET',
    ]);
  });

  it('lets the patient app through with approximate location only', () => {
    expect(checkPermissions('patient', apkDump).ok).toBe(true);
    expect(checkPermissions('patient', aabTree()).ok).toBe(true);
  });

  it('stops the patient app that asks for precise location or the microphone (apk and aab)', () => {
    const apk = checkPermissions(
      'patient',
      `${apkDump}uses-permission: name='android.permission.RECORD_AUDIO'\n`,
    );
    expect(apk.ok).toBe(false);
    expect(apk.problem).toContain('android.permission.RECORD_AUDIO');
    const aab = checkPermissions(
      'patient',
      aabTree(`    E: uses-permission-sdk-23 (line=12)
      A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.ACCESS_FINE_LOCATION" (Raw: "android.permission.ACCESS_FINE_LOCATION")
`),
    );
    expect(aab.ok).toBe(false);
    expect(aab.problem).toContain('android.permission.ACCESS_FINE_LOCATION');
  });

  it('fails closed when nothing can be read, or the app is unknown', () => {
    expect(checkPermissions('patient', 'ERROR: failed to open APK').ok).toBe(false);
    expect(checkPermissions('chw', '').ok).toBe(false);
    expect(checkPermissions('other', apkDump).ok).toBe(false);
  });

  it('lets the CHW app ask for precise location (field visits)', () => {
    expect(
      checkPermissions('chw', "uses-permission: name='android.permission.ACCESS_FINE_LOCATION'\n")
        .ok,
    ).toBe(true);
  });
});
