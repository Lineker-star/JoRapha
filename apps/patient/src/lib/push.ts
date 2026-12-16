import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { Platform } from 'react-native';

import { getDeviceId, registerDevice } from './device';
import { secureStorage } from './secureStorage';
import { supabase } from './supabase';

/*
 * Push notices (Step 5.3). The server only ever sends the neutral sentence "You have a new message in JoRapha": never a
 * name, a place or anything about health, because it shows on a locked screen. Opening it leads to the notices, behind
 * the app lock. Off until the person turns it on here.
 */
const KEY_OWNER = 'jorapha.push.owner';
/** Set while this phone's token still has to be cancelled: that needs a connection, so it may take several tries. */
const KEY_CANCEL = 'jorapha.push.cancel';
const CHANNEL = 'default';

/** off: not asked or turned off. denied: refused in the phone's settings. unavailable: this build cannot receive any. */
export type PushState = 'on' | 'off' | 'denied' | 'unavailable';

// While the app is open: shown quietly, the same neutral sentence.
Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
});

// One change at a time: a sign-out during a registration cancels after it, never before it.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

async function register(userId: string, stillSame: () => boolean): Promise<PushState> {
  if (Platform.OS === 'android')
    // Android shows nothing without a channel. Private: the text stays off the lock screen if the phone hides content.
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'JoRapha',
      importance: AndroidImportance.DEFAULT,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
    ?.eas?.projectId;
  let token: string;
  try {
    if (!projectId) return 'unavailable';
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    // No push service in this build (Firebase file missing), no Google services on the phone, or no connection.
    return 'unavailable';
  }
  await registerDevice();
  if (!stillSame()) return 'off';
  // If the answer is lost, the server may have the token while this phone says "off": then it is cancelled later.
  if ((await secureStorage.getItem(KEY_OWNER)) !== userId)
    await secureStorage.setItem(KEY_CANCEL, '1');
  const { error } = await supabase
    .schema('api')
    .rpc('register_push_token', { p_device_id: await getDeviceId(), p_token: token });
  if (error) throw error;
  await secureStorage.setItem(KEY_OWNER, userId);
  await secureStorage.removeItem(KEY_CANCEL);
  return 'on';
}

export async function pushState(userId: string): Promise<PushState> {
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return permission.canAskAgain ? 'off' : 'denied';
  return (await secureStorage.getItem(KEY_OWNER)) === userId ? 'on' : 'off';
}

/** Asks the phone for permission, then registers this install. Throws when the server could not be told. */
export async function turnOnPush(userId: string, stillSame: () => boolean): Promise<PushState> {
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return permission.canAskAgain ? 'off' : 'denied';
  return inTurn(() => register(userId, stillSame));
}

/** At each start: the token can change. Only for the person who turned it on here; failures wait for the next start. */
export async function refreshPush(userId: string, stillSame: () => boolean): Promise<void> {
  await inTurn(async () => {
    if ((await pushState(userId)) === 'on') await register(userId, stillSame);
  });
}

async function cancelToken(): Promise<void> {
  await Notifications.unregisterForNotificationsAsync();
  await secureStorage.removeItem(KEY_CANCEL);
}

/**
 * This phone stops receiving: the token itself is cancelled. Also at sign-out, so that notices for one person do not
 * keep reaching a phone somebody else uses next. Throws without a connection; finishTurnOff then tries again.
 */
export function turnOffPush(): Promise<void> {
  return inTurn(async () => {
    const wasOn = (await secureStorage.getItem(KEY_OWNER)) !== null;
    if (wasOn) await secureStorage.setItem(KEY_CANCEL, '1');
    await secureStorage.removeItem(KEY_OWNER);
    await Notifications.dismissAllNotificationsAsync();
    if ((await secureStorage.getItem(KEY_CANCEL)) !== null) await cancelToken();
  });
}

/** At each start and return to the app: finishes a cancellation that had no connection. */
export function finishTurnOff(): Promise<void> {
  return inTurn(async () => {
    if ((await secureStorage.getItem(KEY_CANCEL)) !== null) await cancelToken();
  });
}

/** Calls back when the person opens a notice, also the one that started the app. Returns the way to stop. */
export function onNoticeOpened(open: () => void): () => void {
  if (Notifications.getLastNotificationResponse()) {
    Notifications.clearLastNotificationResponse();
    open();
  }
  const subscription = Notifications.addNotificationResponseReceivedListener(() => {
    Notifications.clearLastNotificationResponse();
    open();
  });
  return () => subscription.remove();
}

/** Calls back when a notice arrives while the app is open. */
export function onNoticeReceived(received: () => void): () => void {
  const subscription = Notifications.addNotificationReceivedListener(received);
  return () => subscription.remove();
}
