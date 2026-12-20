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
import { endPushBeforeSignOut, keepPushFor } from './push';
import { clearMapCache } from './mapCache';
import { eraseMedia } from './healthMediaStore';
import { eraseOutbox } from './outboxStore';
import { eraseIfRevoked, keepAfterServerSignOut, settleOnSignIn } from './keptOutbox';
import { deleteRecordCopies } from './recordCopyStore';
import { isStoredSessionGone, readStoredUserId, supabase } from './supabase';
import { withLimit } from './withLimit';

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
  /** The answer says whether the same account is still signed in. */
  startAccountCheck: () => () => boolean;
  /** For a forced sign-out after a slow check: it does nothing if the account has changed meanwhile. */
  startSignOut: () => () => void;
  applyLockSetting: (enabled: boolean) => void;
  signOut: () => void;
  /** "Sign out" was chosen: nothing of this person may be on screen while it runs, or until a failure is answered. */
  signOutState: 'running' | 'failed' | null;
  /** After a failure: stay signed in. */
  dismissSignOut: () => void;
  /** Wait for this before a new sign-in: a slow sign-out removes whichever session is stored when it runs. */
  waitForSignOut: () => Promise<void>;
  /** An e-mail sign-in link did not work. Cleared when the person acts or signs in. */
  linkFailed: boolean;
  /** Number of failed links: each one closes the directory, so that the message is seen. */
  linkFailures: number;
  reportLinkFailure: () => void;
  clearLinkFailure: () => void;
}

/** Longer than the retries of an expired session without a connection. */
const SIGN_OUT_LIMIT = 60_000;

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
  // The account whose lock setting could not be read.
  const [unreadableFor, setUnreadableFor] = useState<number | null>(null);
  const [link, setLink] = useState({ failed: false, failures: 0 });
  const [lockReads, setLockReads] = useState(0);
  const [covered, setCovered] = useState(false);
  const authEventSeen = useRef(false);
  /**
   * The account whose sign-out this app asked for. A sign-out by the server keeps that account's lock: it is asked
   * for again only when the same person signs in.
   */
  const signingOut = useRef<string | null>(null);
  const signOutDone = useRef<Promise<void>>(Promise.resolve());
  const backgroundedAt = useRef<number | null>(null);
  // Cached "lock on" so the re-lock decision is synchronous when the app comes back (no flash of data).
  const lockEnabled = useRef(false);

  const changeUser = useCallback(
    (id: string | null) => {
      if (state.changeUser(id)) update();
      if (id) setLink((l) => (l.failed ? { ...l, failed: false } : l));
    },
    [state, update],
  );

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

  // After a sign-out that this app asked for. Only that account's lock is removed, and only when its stored session
  // is really gone and the same person has not signed in again. A new sign-in waits for this before it reads its own
  // lock setting. Somebody else's sign-in meanwhile changes nothing.
  const removeLock = useCallback(
    (id: string) => {
      disableLock(
        id,
        async () => (await isStoredSessionGone(id)) && state.snapshot().userId !== id,
      ).then(
        (removed) => {
          if (removed && state.snapshot().userId === null) applyLockSetting(false);
        },
        () => undefined,
      );
    },
    [state, applyLockSetting],
  );

  useEffect(() => {
    void readStoredUserId().then((id) => {
      if (!authEventSeen.current) changeUser(id);
      if (id === null) void eraseIfRevoked().catch(() => undefined);
      // Signed in: registering again also re-sends the revocation check, if an earlier attempt never got through.
      else void registerDevice(id).catch(() => undefined);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'INITIAL_SESSION') authEventSeen.current = true;
      if (event === 'SIGNED_OUT') {
        // Requests kept on the phone are personal data too; what the server received stays in the visits list.
        // Erased at once when the person chose to sign out; kept when the server ended the session (keptOutbox).
        const was = state.snapshot().userId;
        if (was && signingOut.current) void eraseOutbox(was).catch(() => undefined);
        else if (was) void keepAfterServerSignOut(was).catch(() => undefined);
        changeUser(null);
        // Also when the server ended the session: the offline copy never stays after a sign-out.
        void deleteRecordCopies();
        // The areas looked at on the map go too.
        void clearMapCache();
        // Health recordings kept on the phone go too.
        eraseMedia();
        // Sent as soon as the session is removed from the phone, before the server answers.
        const id = signingOut.current;
        signingOut.current = null;
        if (id) removeLock(id);
      } else if (session) changeUser(session.user.id);
      // First sign-in on this install registers it (unit of revocation); best effort, retried next sign-in.
      if (event === 'SIGNED_IN' && session) {
        void registerDevice(session.user.id).catch(() => undefined);
        void settleOnSignIn(session.user.id).catch(() => undefined);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [changeUser, removeLock, state]);

  // Cold start, sign-in or another account: lock if the app lock is on. shown.account changes each time, even when
  // the same person signs in again.
  const { userId, account } = shown;
  useEffect(() => {
    if (!userId) return;
    let current = true;
    isLockEnabled(userId).then(
      (enabled) => {
        // An answer that arrives after a sign-out or an account change is ignored.
        if (!current || !state.isAccount(account)) return;
        setUnreadableFor(null);
        applyLockSetting(enabled);
        state.decide(shouldLock(enabled, null, Date.now()));
        update();
      },
      () => {
        // Never "unlocked": the app stays locked and offers to try again.
        if (current && state.isAccount(account)) setUnreadableFor(account);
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

  // Notices on this phone are for the signed-in person only: cancelled after a sign-out or for another account, and
  // tried again while there is no connection.
  useEffect(() => {
    if (userId === undefined) return;
    const check = () => void keepPushFor(userId).catch(() => undefined);
    check();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => subscription.remove();
  }, [userId, account]);

  // The lock is removed afterwards (removeLock). If the session cannot be removed, there is no SIGNED_OUT event and
  // the lock stays.
  const signOut = useCallback(() => {
    const id = state.snapshot().userId ?? null;
    signingOut.current = id;
    const left = state.snapshot().account;
    const ended = state.startSignOut();
    update();
    // The offline copy of the record is personal data: erased at sign-out (Step 4.2 retention).
    const done = deleteRecordCopies()
      // Also here, before the session is removed: a kill before SIGNED_OUT must not leave the map areas behind.
      .then(clearMapCache)
      .then(eraseMedia)
      .then(() => (id ? eraseOutbox(id) : undefined))
      .then(() => (id ? endPushBeforeSignOut(id) : undefined))
      // It removes whichever session is stored when it runs: a late one must not end the next person's.
      .then(() => (state.isAccount(left) ? supabase.auth.signOut({ scope: 'local' }) : undefined))
      .then(
        () => undefined,
        () => undefined,
      )
      .then(() => {
        // A later sign-out of another account is not this one's to clear.
        if (signingOut.current === id) signingOut.current = null;
      });
    // Still the same account, or no end in sight: the person is told that they are still signed in.
    const finish = () => {
      if (!ended()) return;
      // The phone may be in other hands by now: staying signed in needs the PIN, if there is one.
      if (lockEnabled.current) state.relock();
      update();
    };
    void withLimit(done, SIGN_OUT_LIMIT).then(finish, finish);
    signOutDone.current = Promise.all([signOutDone.current, done]).then(() => undefined);
  }, [state, update]);
  const dismissSignOut = useCallback(() => {
    state.dismissSignOut();
    update();
  }, [state, update]);
  const waitForSignOut = useCallback(() => signOutDone.current, []);

  const retryLock = useCallback(() => {
    setUnreadableFor(null); // shows the spinner until the new answer
    setLockReads((n) => n + 1);
  }, []);
  const startAccountCheck = useCallback(() => {
    const started = state.snapshot().account;
    return () => state.isAccount(started);
  }, [state]);
  const startSignOut = useCallback(() => {
    const sameAccount = startAccountCheck();
    return () => {
      if (sameAccount()) signOut();
    };
  }, [startAccountCheck, signOut]);
  const reportLinkFailure = useCallback(() => {
    if (state.snapshot().userId) return; // already signed in: nothing to explain
    setLink((l) => ({ failed: true, failures: l.failures + 1 }));
  }, [state]);
  const clearLinkFailure = useCallback(
    () => setLink((l) => (l.failed ? { ...l, failed: false } : l)),
    [],
  );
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
      lockUnreadable: unreadableFor === shown.account,
      covered,
      retryLock,
      startUnlock,
      startRequest,
      startAccountCheck,
      startSignOut,
      applyLockSetting,
      signOut,
      signOutState: shown.signOut,
      dismissSignOut,
      waitForSignOut,
      linkFailed: link.failed,
      linkFailures: link.failures,
      reportLinkFailure,
      clearLinkFailure,
    }),
    [
      shown,
      unreadableFor,
      link,
      covered,
      retryLock,
      startUnlock,
      startRequest,
      startAccountCheck,
      startSignOut,
      applyLockSetting,
      signOut,
      dismissSignOut,
      waitForSignOut,
      reportLinkFailure,
      clearLinkFailure,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
