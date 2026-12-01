import { shouldLock } from '@jorapha/domain';
import * as ScreenCapture from 'expo-screen-capture';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';

import { disableLock, isLockEnabled } from './appLock';
import { registerDevice } from './device';
import { createLockState } from './lockState';
import { isStoredSessionGone, readStoredUserId, supabase } from './supabase';

interface AppSession {
  /** From the session stored on the phone (works offline). null = signed out, undefined = not known yet. */
  userId: string | null | undefined;
  /** null = not decided yet: nothing may be shown. */
  locked: boolean | null;
  /** The lock setting could not be read. The app stays locked until a retry works. */
  lockUnreadable: boolean;
  /** The app is in the background with the lock on: cover the screen. */
  covered: boolean;
  /** Changes with the account: anything opened for an earlier number must be closed. */
  account: number;
  retryLock: () => void;
  /** Call when an unlock attempt or a location request STARTS. The answer says whether it is still allowed now. */
  startUnlock: () => () => boolean;
  startRequest: () => () => boolean;
  applyLockSetting: (enabled: boolean) => void;
  signOut: () => void;
}

const Context = createContext<AppSession | null>(null);

export function useAppSession(): AppSession {
  const session = useContext(Context);
  if (!session) throw new Error('AppSessionProvider is missing');
  return session;
}

/**
 * The account and the app lock, once for the whole app, above every route. With one copy per screen, a second home
 * screen (after an e-mail sign-in link) kept its own lock, and Back could show the other one unlocked (security
 * review, 2026-12-01). The rules are in lockState.ts.
 */
export function AppSessionProvider({ children }: { children: ReactNode }) {
  // Readable at once: React may unmount a screen a little after a decision, and nothing may start in between.
  const [state] = useState(createLockState);
  const [shown, setShown] = useState(state.snapshot);
  const update = useCallback(() => setShown(state.snapshot()), [state]);
  const [lockUnreadable, setLockUnreadable] = useState(false);
  const [lockReads, setLockReads] = useState(0);
  const [covered, setCovered] = useState(false);
  const authEventSeen = useRef(false);
  const backgroundedAt = useRef<number | null>(null);
  // Cached "lock on" so the re-lock decision is synchronous when the app comes back (no flash of data).
  const lockEnabled = useRef(false);

  const changeUser = useCallback(
    (id: string | null) => {
      if (state.changeUser(id)) update();
    },
    [state, update],
  );

  useEffect(() => {
    void readStoredUserId().then((id) => {
      if (!authEventSeen.current) changeUser(id);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'INITIAL_SESSION') authEventSeen.current = true;
      if (event === 'SIGNED_OUT') changeUser(null);
      else if (session) changeUser(session.user.id);
      // First sign-in on this install registers it (unit of revocation); best effort, retried next sign-in.
      if (event === 'SIGNED_IN') void registerDevice().catch(() => undefined);
    });
    return () => data.subscription.unsubscribe();
  }, [changeUser]);

  const applyLockSetting = useCallback((enabled: boolean) => {
    lockEnabled.current = enabled;
    // With the lock on, no screenshots and no recent-apps preview of health data (Android FLAG_SECURE).
    void (
      enabled ? ScreenCapture.preventScreenCaptureAsync() : ScreenCapture.allowScreenCaptureAsync()
    ).catch(() => undefined);
    // iOS also has its own cover for the app switcher, which does not wait for JavaScript. It fades in, so the
    // app's opaque cover stays. Check both on a phone.
    if (Platform.OS === 'ios') {
      void (
        enabled
          ? ScreenCapture.enableAppSwitcherProtectionAsync(1)
          : ScreenCapture.disableAppSwitcherProtectionAsync()
      ).catch(() => undefined);
    }
  }, []);

  // Cold start, sign-in or another account: lock if the app lock is on. shown.account changes each time, even when
  // the same person signs in again.
  const { userId, account } = shown;
  useEffect(() => {
    if (!userId) return;
    let current = true;
    isLockEnabled().then(
      (enabled) => {
        // An answer that arrives after a sign-out or an account change is ignored.
        if (!current || !state.isAccount(account)) return;
        setLockUnreadable(false);
        applyLockSetting(enabled);
        state.decide(shouldLock(enabled, null, Date.now()));
        update();
      },
      () => {
        // Never "unlocked": the app stays locked and offers to try again.
        if (current) setLockUnreadable(true);
      },
    );
    return () => {
      current = false;
    };
  }, [userId, account, lockReads, state, update, applyLockSetting]);

  // Coming back after a while in the background: lock again, synchronously, before anything is shown.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        backgroundedAt.current ??= Date.now();
        setCovered(lockEnabled.current);
        return;
      }
      const at = backgroundedAt.current;
      backgroundedAt.current = null;
      if (at !== null && shouldLock(lockEnabled.current, at, Date.now())) {
        state.relock();
        update();
      }
      setCovered(false);
    });
    return () => subscription.remove();
  }, [state, update]);

  // Sign out FIRST, then remove the lock, and only when the stored session is really gone and nobody else has signed
  // in meanwhile. If that cannot be checked, the lock stays.
  const signOut = useCallback(() => {
    void (async () => {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      if (state.snapshot().userId !== null || !(await isStoredSessionGone())) return;
      if (state.snapshot().userId !== null) return;
      await disableLock();
      if (state.snapshot().userId === null) applyLockSetting(false);
    })().catch(() => undefined);
  }, [state, applyLockSetting]);

  const retryLock = useCallback(() => setLockReads((n) => n + 1), []);
  const startUnlock = useCallback(() => {
    const attempt = state.startUnlock();
    return () => {
      const unlocked = attempt();
      if (unlocked) update();
      return unlocked;
    };
  }, [state, update]);
  const startRequest = useCallback(() => {
    const allowed = state.startRequest();
    return () => AppState.currentState === 'active' && allowed();
  }, [state]);

  const value = useMemo<AppSession>(
    () => ({
      ...shown,
      lockUnreadable,
      covered,
      retryLock,
      startUnlock,
      startRequest,
      applyLockSetting,
      signOut,
    }),
    [
      shown,
      lockUnreadable,
      covered,
      retryLock,
      startUnlock,
      startRequest,
      applyLockSetting,
      signOut,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
