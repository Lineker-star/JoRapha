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
    // READ_MEDIA_ covers images, video, audio and READ_MEDIA_VISUAL_USER_SELECTED.
    'android.permission.READ_MEDIA_',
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
 * `unreadable` counts uses-permission entries whose name could not be read (another format, a resource reference):
 * the check refuses the build when there is any, so a change in aapt2's output cannot hide a permission.
 */
export function parsePermissions(text) {
  const found = new Set();
  let unreadable = 0;
  // The uses-permission element being read from the tree output: its indent and whether its name was read.
  let open = null;
  const close = () => {
    if (open && !open.named) unreadable += 1;
    open = null;
  };
  for (const line of text.split(/\r?\n/)) {
    const flat = /^\s*uses-permission[\w-]*:(.*)$/.exec(line);
    if (flat) {
      const name = /^\s*name='([^']*)'/.exec(flat[1]);
      if (name && NAME.test(name[1])) found.add(name[1]);
      else unreadable += 1;
      continue;
    }
    const element = /^(\s*)E: (\S+)/.exec(line);
    if (element) {
      if (open && element[1].length <= open.depth) close();
      if (!open && element[2].startsWith('uses-permission')) {
        open = { depth: element[1].length, named: false };
      }
      continue;
    }
    if (!open) continue;
    const attribute = /^(\s*)A: \S*:name(?:\([^)]*\))?=(.*)$/.exec(line);
    if (!attribute || attribute[1].length <= open.depth || open.named) continue;
    const quoted = /^"([^"]*)"/.exec(attribute[2]);
    if (quoted && NAME.test(quoted[1])) {
      found.add(quoted[1]);
      open.named = true;
    }
  }
  close();
  return { permissions: [...found].sort(), unreadable };
}

/**
 * Fails closed: no permission read at all (every app asks at least for INTERNET), or any uses-permission entry
 * whose name could not be read, means the tool output was not understood, so the build is not let through.
 * A forbidden entry also covers its longer forms (FOREGROUND_SERVICE covers FOREGROUND_SERVICE_MICROPHONE).
 */
export function checkPermissions(app, text) {
  if (!Object.hasOwn(FORBIDDEN, app)) {
    return { ok: false, permissions: [], problem: `unknown app: ${app}` };
  }
  const { permissions, unreadable } = parsePermissions(text);
  if (permissions.length === 0) {
    return {
      ok: false,
      permissions,
      problem: 'no permission could be read from the build (tool output not understood)',
    };
  }
  if (unreadable > 0) {
    return {
      ok: false,
      permissions,
      problem: `${unreadable} permission entr${unreadable === 1 ? 'y' : 'ies'} could not be read (tool output not understood)`,
    };
  }
  const forbidden = permissions.filter((p) => FORBIDDEN[app].some((f) => p.startsWith(f)));
  if (forbidden.length > 0) {
    return {
      ok: false,
      permissions,
      problem: `the ${app} app asks for a permission it must not have: ${forbidden.join(', ')}`,
    };
  }
  return { ok: true, permissions, problem: null };
}
