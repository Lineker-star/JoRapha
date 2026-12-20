// Rules for the Android permissions a built app may ask for. Used by check-android-permissions.mjs in the Android
// test build (.apk) and the release build (.aab) workflows; the rules are here so the unit test checks them.

/**
 * Permissions an app must never ask for, whatever a library manifest adds. The patient app promises approximate
 * location only and never records (app.config.ts blockedPermissions); the CHW app has no list yet.
 */
export const FORBIDDEN = {
  patient: [
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_BACKGROUND_LOCATION',
    'android.permission.RECORD_AUDIO',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.READ_MEDIA_AUDIO',
  ],
  chw: [],
};

const NAME = /^[A-Za-z][\w.]*$/;

/**
 * The permissions asked for, read from either output of aapt2:
 *  - `aapt2 dump permissions app.apk`: lines `uses-permission: name='android.permission.X'`
 *  - `aapt2 dump xmltree --file base/manifest/AndroidManifest.xml app.aab`: an `E: uses-permission` element
 *    followed by its `A: ...:name(0x01010003)="android.permission.X"` attribute.
 * Only uses-permission elements count; a permission named elsewhere (a service's protection) is not asked for.
 */
export function parsePermissions(text) {
  const found = new Set();
  let inUsesPermission = false;
  let depth = -1;
  for (const line of text.split(/\r?\n/)) {
    const flat = /^\s*uses-permission(?:-sdk-23)?: name='([^']+)'/.exec(line);
    if (flat && NAME.test(flat[1])) {
      found.add(flat[1]);
      continue;
    }
    const element = /^(\s*)E: (\S+)/.exec(line);
    if (element) {
      inUsesPermission =
        element[2] === 'uses-permission' || element[2] === 'uses-permission-sdk-23';
      depth = element[1].length;
      continue;
    }
    if (!inUsesPermission) continue;
    const attribute = /^(\s*)A: \S*:name\([^)]*\)="([^"]+)"/.exec(line);
    if (attribute && attribute[1].length > depth && NAME.test(attribute[2]))
      found.add(attribute[2]);
  }
  return [...found].sort();
}

/**
 * Fails closed: no permission read at all means the tool output was not understood (every app asks at least for
 * INTERNET), so the build is not let through.
 */
export function checkPermissions(app, text) {
  if (!Object.hasOwn(FORBIDDEN, app))
    return { ok: false, permissions: [], problem: `unknown app: ${app}` };
  const permissions = parsePermissions(text);
  if (permissions.length === 0) {
    return {
      ok: false,
      permissions,
      problem: 'no permission could be read from the build (tool output not understood)',
    };
  }
  const forbidden = permissions.filter((p) => FORBIDDEN[app].includes(p));
  if (forbidden.length > 0) {
    return {
      ok: false,
      permissions,
      problem: `the ${app} app asks for a permission it must not have: ${forbidden.join(', ')}`,
    };
  }
  return { ok: true, permissions, problem: null };
}
