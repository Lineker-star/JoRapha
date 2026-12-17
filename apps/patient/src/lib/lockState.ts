/**
 * Rules of the account and the app lock, without any native module so they can be unit-tested (AppSession.tsx).
 *
 * - Locked until decided: at start, after a sign-in, and after any account change.
 * - Every account change and every new lock ends what was started before: a PIN check, a fingerprint prompt or a
 *   location request that finishes late changes nothing.
 * - Signed out, only the public directory can be open, and there is nothing to lock.
 * - A sign-out hides everything of the account until the account is gone. If it fails, the app says so and waits for
 *   the person: it never starts again by itself.
 */
export interface LockSnapshot {
  userId: string | null | undefined;
  locked: boolean | null;
  account: number;
  /** "Sign out" was chosen for this account: running, or it did not work. */
  signOut: 'running' | 'failed' | null;
}

export function createLockState() {
  let userId: string | null | undefined = undefined;
  let locked: boolean | null = null;
  let account = 0;
  /** Changes with every account change and every new lock. */
  let generation = 0;
  let signOut: LockSnapshot['signOut'] = null;
  let signOutAttempt = 0;

  return {
    snapshot: (): LockSnapshot => ({ userId, locked, account, signOut }),
    isAccount: (n: number) => n === account,

    /** False when nothing changed (for example, a refreshed session of the same person). */
    changeUser(id: string | null): boolean {
      if (id === userId) return false;
      userId = id;
      locked = null;
      signOut = null;
      signOutAttempt++;
      account++;
      generation++;
      return true;
    },

    /** The first decision for an account. A later one can lock, but never unlock. */
    decide(lock: boolean): void {
      if (lock) locked = true;
      else if (locked === null) locked = false;
    },

    relock(): void {
      if (!userId) return;
      generation++;
      // Not decided yet (another account's setting may still be in use): the decision comes from this account's own
      // setting, and nothing is shown until then.
      if (locked !== null) locked = true;
    },

    /** The answer is for when the attempt has ended. True when the same account is still there: it failed. */
    startSignOut(): () => boolean {
      const attempt = ++signOutAttempt;
      signOut = userId ? 'running' : null;
      return () => {
        if (attempt !== signOutAttempt || signOut !== 'running') return false;
        signOut = 'failed';
        return true;
      };
    },

    /** The person chose to stay signed in after a failure. The lock is unchanged. */
    dismissSignOut(): void {
      if (signOut === 'failed') signOut = null;
    },

    startUnlock(): () => boolean {
      const started = generation;
      return () => {
        if (started !== generation || !userId || locked !== true) return false;
        locked = false;
        return true;
      };
    },

    startRequest(): () => boolean {
      const started = generation;
      return () => started === generation && (userId === null || locked === false);
    },
  };
}
