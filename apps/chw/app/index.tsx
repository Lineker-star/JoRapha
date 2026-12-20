import { PowerSyncContext, type PowerSyncDatabase } from '@powersync/react-native';
import type { Session } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, AppState, BackHandler, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { askDeviceStatus, sendDeviceCheck } from '../src/lib/deviceCheck';
import { getDatabaseOwner, getDeviceId } from '../src/lib/deviceIdentity';
import { markStartup } from '../src/metrics';
import { secureStorage } from '../src/lib/secureStorage';
import { AUTH_STORAGE_KEY, readStoredUserId, supabase } from '../src/lib/supabase';
import { shouldLockOnReturn } from '../src/lib/idleLock';
import { resetBackoff, SupabaseConnector } from '../src/powersync/connector';
import { ensureOwner, openDatabase, purgeDatabase } from '../src/powersync/database';
import { EnrolScreen } from '../src/screens/EnrolScreen';
import { HealthInfoScreen } from '../src/screens/HealthInfoScreen';
import { HouseholdsScreen } from '../src/screens/HouseholdsScreen';
import { LockScreen } from '../src/screens/LockScreen';
import { type VisitHousehold, VisitScreen } from '../src/screens/VisitScreen';
import { refreshHealthInfo } from '../src/lib/healthInfo';
import { refreshReference } from '../src/lib/reference';
import { SignInScreen } from '../src/screens/SignInScreen';

async function registerDevice(deviceId: string): Promise<void> {
  const { error } = await supabase.schema('api').rpc('register_device', {
    p_device_id: deviceId,
    p_app: 'chw',
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    p_app_version: Constants.expoConfig?.version ?? null,
  });
  if (error) throw error;
  // The hash of this phone's secret, so it can learn of a revocation after its session has ended. Best effort.
  await sendDeviceCheck(deviceId).catch(() => undefined);
}

/**
 * Signed out (by the server, or found signed out at start): ask with this phone's secret whether the database owner's
 * device was revoked. A revocation ends every sign-in (0058), so a stolen phone never reaches sync-ingest again; this
 * is how it still erases its data. Only a clear "revoked" erases; offline or unclear changes nothing.
 */
async function wipeIfRevoked(onWiped: () => void): Promise<void> {
  const owner = await getDatabaseOwner().catch(() => null);
  if (!owner || (await askDeviceStatus(owner)) !== 'revoked') return;
  console.warn('[auth] device revoked while signed out: erasing');
  onWiped();
  await purgeDatabase({
    forgetDeviceOf: owner,
    openIfClosed: true,
    // Still nobody signed in, and the database still that CHW's: otherwise a later CHW's data is not touched.
    stillApplies: async () =>
      (await readStoredUserId()) === null && (await getDatabaseOwner()) === owner,
  }).catch(() => undefined);
}

export default function ChwHome() {
  const { t } = useTranslation();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // The stored session decides "signed in", not getSession(): see readStoredUserId (offline lock-out, 2026-11-27).
  const [storedUserId, setStoredUserId] = useState<string | null | undefined>(undefined);
  const [db, setDb] = useState<PowerSyncDatabase | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [fatal, setFatal] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [readingHealth, setReadingHealth] = useState(false);
  const [visiting, setVisiting] = useState<VisitHousehold | null>(null);
  const [otherUserPending, setOtherUserPending] = useState(false);
  // Locked at every start and after 5 minutes away; the phone's own PIN or fingerprint unlocks (Step 4.2).
  const [locked, setLocked] = useState(true);
  // Covered whenever the app is not on screen, so the app switcher never shows household data.
  const [covered, setCovered] = useState(false);
  const backgroundedAt = useRef<number | null>(null);
  const connectorRef = useRef<SupabaseConnector | null>(null);
  const dbRef = useRef<PowerSyncDatabase | null>(null);
  // Once any auth event arrived, the slower stored-session read must not overwrite it.
  const authEventSeen = useRef(false);

  useEffect(() => {
    void readStoredUserId().then((id) => {
      markStartup('stored session read');
      if (!authEventSeen.current) setStoredUserId(id);
      if (id === null) void wipeIfRevoked(() => setRevoked(true));
    });
    // May take ~27 s offline with an expired token (refresh retries); nothing waits for it.
    void supabase.auth.getSession().then(({ data }) => {
      markStartup('session loaded');
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // Diagnostics for the fault tests: event name and whether a session came with it, nothing else.
      console.warn(`[auth] event ${event} session=${s ? 'yes' : 'no'}`);
      if (event !== 'INITIAL_SESSION') authEventSeen.current = true;
      setSession(s);
      // A real sign-out or a refresh token rejected by the server removes the stored session.
      if (event === 'SIGNED_OUT') {
        setStoredUserId(null);
        void wipeIfRevoked(() => setRevoked(true));
      } else if (s) setStoredUserId(s.user.id);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Only a confirmed revocation from the server purges local data (never an unknown or unreachable device).
  // Sign out BEFORE purging: once the session is gone fetchCredentials returns null, so a connection still being
  // set up cannot download data again into the cleared database.
  // The signed-in CHW, for callbacks that outlive a render (kept current by an effect below).
  const userIdRef = useRef<string | null>(null);
  const onDeviceRevoked = useCallback(() => {
    console.warn('[auth] app sign-out: device revoked');
    // No reconnect may start on a database that is being erased.
    dbRef.current = null;
    connectorRef.current = null;
    setRevoked(true);
    const revokedUser = userIdRef.current;
    void supabase.auth
      .signOut({ scope: 'local' })
      .catch(() => undefined)
      // The revoked id is dropped only once the stored session is really gone (read directly: a failed read
      // keeps the id): a session left behind could otherwise register a fresh id without the CHW's password.
      // Kept, the revoked id keeps hitting the revocation.
      .then(() =>
        secureStorage.getItem(AUTH_STORAGE_KEY).then(
          (stored) => stored === null,
          () => false,
        ),
      )
      .then((gone) => purgeDatabase({ forgetDeviceOf: gone ? revokedUser : null }))
      .catch(() => undefined);
  }, []);

  // Keyed on the user, not the session object: a routine token refresh must not reopen and reconnect.
  const userId = session?.user.id ?? storedUserId ?? null;
  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);
  // Another account (or none): nothing of the previous one is drawn while this one is checked, and the lock
  // applies again. The database is shown only after ensureOwner says it belongs to this account.
  const [shownFor, setShownFor] = useState(userId);
  if (shownFor !== userId) {
    setShownFor(userId);
    setDb(null);
    setLocked(true);
    setVisiting(null);
    setEnrolling(false);
    setReadingHealth(false);
    setOtherUserPending(false);
  }
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      let database: PowerSyncDatabase;
      try {
        database = await openDatabase();
      } catch {
        // Encryption inactive or key lost: refuse to run rather than store data unencrypted or lose the queue.
        if (!cancelled) setFatal(true);
        return;
      }
      markStartup('database opened');
      // Another account since this started: its own effect checks the owner, never this one.
      if (cancelled) return;
      let owned: boolean;
      let deviceId: string;
      try {
        owned = await ensureOwner(database, userId);
        // Read after the owner check: a hand-over wipe drops the previous CHW's device id (bound to their account).
        deviceId = await getDeviceId(userId);
      } catch {
        // Secure store or local database failure: stop on the error screen rather than spin forever.
        if (!cancelled) setFatal(true);
        return;
      }
      if (!owned) {
        // Another CHW's unsent records are on this phone: show nothing, sync nothing.
        if (!cancelled) setOtherUserPending(true);
        return;
      }
      markStartup('device id read');
      if (cancelled) return;
      setOtherUserPending(false);
      // Offline-first: the local list is shown now, whatever the network does (a stalled 2G request kept the
      // spinner up for minutes on 2026-11-27). Registration and sync run in the background.
      setDb(database);
      // Best effort: if registration fails, the first upload answers DEVICE_UNKNOWN and the connector registers
      // again before retrying; nothing is purged.
      void registerDevice(deviceId).catch(() => undefined);
      const connector = new SupabaseConnector(deviceId, {
        onDeviceRevoked,
        registerDevice: () => registerDevice(deviceId),
      });
      connectorRef.current = connector;
      dbRef.current = database;
      void database.connect(connector).catch(() => undefined); // errors surface in the sync status on screen
    })();
    return () => {
      cancelled = true;
      dbRef.current = null;
      connectorRef.current = null;
    };
  }, [userId, onDeviceRevoked]);

  /** "Sync now" and coming back to the screen: end any back-off and reconnect (uploads, then downloads). */
  const syncNow = useCallback(() => {
    const database = dbRef.current;
    const connector = connectorRef.current;
    if (!database || !connector) return;
    resetBackoff();
    void database.connect(connector).catch(() => undefined);
    // Forms, activities and facility phones too (best effort; the previous copy stays when offline).
    void refreshReference(database).catch(() => false);
    // Health information too, so it can be read during a visit without a network.
    void refreshHealthInfo(database).catch(() => false);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        setCovered(true);
        backgroundedAt.current ??= Date.now();
        return;
      }
      setCovered(false);
      if (shouldLockOnReturn(backgroundedAt.current, Date.now())) setLocked(true);
      backgroundedAt.current = null;
      syncNow();
    });
    return () => subscription.remove();
  }, [syncNow]);

  // Android Back on the enrolment form goes back to the list (the visit screen handles its own).
  useEffect(() => {
    if (!enrolling) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setEnrolling(false);
      return true;
    });
    return () => subscription.remove();
  }, [enrolling]);

  const closeHealth = useCallback(() => setReadingHealth(false), []);

  // The households screen allows this only when the upload queue is empty. Sign out first (see onDeviceRevoked).
  async function signOut() {
    console.warn('[auth] app sign-out: user tapped Sign out');
    dbRef.current = null;
    connectorRef.current = null;
    setDb(null);
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    await purgeDatabase({ forgetDeviceOf: null });
  }

  if (fatal) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-white px-6">
        <Text className="text-center text-lg text-red-800">{t('chw.encryptionMissing')}</Text>
      </SafeAreaView>
    );
  }
  if (otherUserPending) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-white px-6">
        <Text className="text-center text-lg text-red-800">{t('chw.otherUserPending')}</Text>
      </SafeAreaView>
    );
  }
  if (revoked && !userId) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-white px-6">
        <Text testID="chw-device-revoked" className="text-center text-lg text-ink-900">
          {t('chw.deviceRevoked')}
        </Text>
      </SafeAreaView>
    );
  }
  if (storedUserId === undefined || (userId && !db)) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator />
      </View>
    );
  }
  if (!userId || !db) return <SignInScreen />;
  // The lock and the cover are drawn OVER the screen, so a form being filled in survives the lock; underneath,
  // nothing can be touched or read by a screen reader.
  const hidden = locked || covered;
  return (
    <View className="flex-1">
      <View
        className="flex-1"
        pointerEvents={hidden ? 'none' : 'auto'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
        <PowerSyncContext.Provider value={db}>
          {visiting ? (
            <VisitScreen household={visiting} onDone={() => setVisiting(null)} />
          ) : readingHealth ? (
            <HealthInfoScreen onBack={closeHealth} />
          ) : enrolling ? (
            <EnrolScreen onBack={() => setEnrolling(false)} />
          ) : (
            <HouseholdsScreen
              onSignOut={() => void signOut()}
              onEnrol={() => setEnrolling(true)}
              onSyncNow={syncNow}
              onVisit={setVisiting}
              onHealthInfo={() => setReadingHealth(true)}
            />
          )}
        </PowerSyncContext.Provider>
      </View>
      {hidden ? (
        <View className="absolute inset-0 bg-white">
          {locked ? <LockScreen onUnlocked={() => setLocked(false)} /> : null}
        </View>
      ) : null}
    </View>
  );
}
