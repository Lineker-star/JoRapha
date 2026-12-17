import { describe, expect, it } from 'vitest';

import { createLockState } from './lockState';

function signedIn(locked: boolean) {
  const state = createLockState();
  state.changeUser('a');
  state.decide(locked);
  return state;
}

describe('app lock rules', () => {
  it('is locked until decided, and allows nothing while the account is not known', () => {
    const state = createLockState();
    expect(state.snapshot()).toMatchObject({ userId: undefined, locked: null });
    expect(state.startRequest()()).toBe(false);
    state.changeUser('a');
    expect(state.snapshot().locked).toBeNull();
    expect(state.startRequest()()).toBe(false);
  });

  it('unlocks with an attempt that started after the lock', () => {
    const state = signedIn(true);
    expect(state.startUnlock()()).toBe(true);
    expect(state.snapshot().locked).toBe(false);
  });

  it('ignores a PIN or fingerprint check that finishes after a new lock', () => {
    const state = signedIn(true);
    const late = state.startUnlock();
    state.relock();
    expect(late()).toBe(false);
    expect(state.snapshot().locked).toBe(true);
  });

  it('ignores one that finishes after another account signed in', () => {
    const state = signedIn(true);
    const late = state.startUnlock();
    state.changeUser('b');
    expect(late()).toBe(false);
    state.decide(true);
    expect(late()).toBe(false);
    expect(state.snapshot()).toMatchObject({ userId: 'b', locked: true });
  });

  it('asks again when the same person signs out and back in', () => {
    const state = signedIn(false);
    const before = state.snapshot().account;
    state.changeUser(null);
    state.changeUser('a');
    expect(state.snapshot().locked).toBeNull();
    expect(state.isAccount(before)).toBe(false);
    expect(state.changeUser('a')).toBe(false);
  });

  it('never lets a late decision unlock the app', () => {
    const state = signedIn(true);
    state.decide(false);
    expect(state.snapshot().locked).toBe(true);
  });

  it('does not lock an account before its own setting is known, but ends what was started', () => {
    const state = createLockState();
    state.changeUser('b');
    const request = state.startRequest();
    state.relock();
    expect(state.snapshot().locked).toBeNull();
    state.decide(false);
    expect(state.snapshot().locked).toBe(false);
    expect(request()).toBe(false);
  });

  it('has nothing to lock when signed out, so a leftover lock setting blocks nothing', () => {
    const state = createLockState();
    state.changeUser(null);
    state.relock();
    expect(state.snapshot().locked).toBeNull();
    expect(state.startRequest()()).toBe(true);
  });
});

describe('location requests', () => {
  it.each<[string, (s: ReturnType<typeof createLockState>) => void]>([
    ['a new lock', (s) => s.relock()],
    ['a sign-out', (s) => void s.changeUser(null)],
    ['another account', (s) => void s.changeUser('b')],
  ])('end with %s, even after a later unlock', (_name, event) => {
    const state = signedIn(false);
    const allowed = state.startRequest();
    expect(allowed()).toBe(true);
    event(state);
    expect(allowed()).toBe(false);
    state.startUnlock()();
    expect(allowed()).toBe(false);
  });

  it('started signed out end with a sign-in', () => {
    const state = createLockState();
    state.changeUser(null);
    const allowed = state.startRequest();
    state.changeUser('a');
    state.decide(false);
    expect(allowed()).toBe(false);
  });

  it('hides the account while it signs out, and shows nothing of that to the next one', () => {
    const state = signedIn(false);
    const ended = state.startSignOut();
    expect(state.snapshot().signOut).toBe('running');
    state.changeUser(null);
    expect(state.snapshot().signOut).toBeNull();
    state.changeUser('b');
    expect(ended()).toBe(false);
    expect(state.snapshot().signOut).toBeNull();
  });

  it('says when a sign-out failed, and does not unlock anything by that', () => {
    const state = signedIn(true);
    expect(state.startSignOut()()).toBe(true);
    expect(state.snapshot()).toMatchObject({ userId: 'a', locked: true, signOut: 'failed' });
    state.dismissSignOut();
    expect(state.snapshot()).toMatchObject({ locked: true, signOut: null });
  });

  it('asks for the PIN again when the app locks after a failure', () => {
    const state = signedIn(false);
    state.startSignOut()();
    state.relock();
    state.dismissSignOut();
    expect(state.snapshot()).toMatchObject({ userId: 'a', locked: true, signOut: null });
  });

  it('ignores the end of an earlier attempt, and a dismissal while one is running', () => {
    const state = signedIn(false);
    const first = state.startSignOut();
    const second = state.startSignOut();
    expect(first()).toBe(false);
    state.dismissSignOut();
    expect(state.snapshot().signOut).toBe('running');
    expect(second()).toBe(true);
  });
});
