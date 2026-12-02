/**
 * Rules of the account and the app lock, without any native module so they can be unit-tested (AppSession.tsx).
 *
 * - Locked until decided: at start, after a sign-in, and after any account change.
 * - Every account change and every new lock ends what was started before: a PIN check, a fingerprint prompt or a
 *   location request that finishes late changes nothing.
 * - Signed out, only the public directory can be open, and there is nothing to lock.
 */
export interface LockSnapshot {
  userId: string | null | undefined;
  locked: boolean | null;
  account: number;
}

export function createLockState() {
  let userId: string | null | undefined = undefined;
  let locked: boolean | null = null;
  let account = 0;
  /** Changes with every account change and every new lock. */
  let generation = 0;

  return {
    snapshot: (): LockSnapshot => ({ userId, locked, account }),
    isAccount: (n: number) => n === account,

    /** False when nothing changed (for example, a refreshed session of the same person). */
    changeUser(id: string | null): boolean {
      if (id === userId) return false;
      userId = id;
      locked = null;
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
