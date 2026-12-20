import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, AppState, BackHandler, Linking, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmergencyLine } from '../src/components/screen';
import { Message, PrimaryButton, SecondaryButton } from '../src/components/ui';
import { TabBar, type TabItem } from '../src/components/TabBar';
import { SITE_URL } from '../src/config';
import { useAppSession } from '../src/lib/AppSession';
import { unreadCount } from '../src/lib/inbox';
import { openOutbox, resetSending, sendOutbox } from '../src/lib/outboxStore';
import { onNoticeOpened, onNoticeReceived, refreshPush } from '../src/lib/push';
import type { Appointment } from '../src/lib/appointments';
import { AppointmentsTab } from '../src/screens/AppointmentsTab';
import { BookScreen } from '../src/screens/BookScreen';
import { DirectoryScreen } from '../src/screens/DirectoryScreen';
import { HomeTab } from '../src/screens/HomeTab';
import { LockScreen } from '../src/screens/LockScreen';
import { HealthInfoScreen } from '../src/screens/HealthInfoScreen';
import { MessagesScreen } from '../src/screens/MessagesScreen';
import { NoticesTab } from '../src/screens/NoticesTab';
import { ProfileTab } from '../src/screens/ProfileTab';
import { RecordScreen } from '../src/screens/RecordScreen';
import { SignInScreen } from '../src/screens/SignInScreen';

type Tab = 'home' | 'appointments' | 'care' | 'notices' | 'profile';
/** Opened over a tab. `book` with a visit: another time for it. */
type Panel =
  | { kind: 'record' }
  | { kind: 'health' }
  | { kind: 'book'; move: Appointment | null }
  | { kind: 'messages'; appointment: Appointment };

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const session = useAppSession();
  const { userId, locked, covered, account, startRequest, startUnlock, signOut } = session;
  // What is open belongs to one account: a sign-in, a sign-out or another account starts again at the first tab. So
  // does a failed e-mail link, so that its message is seen.
  const accountKey = `${account}:${session.linkFailures}`;
  const [open, setOpen] = useState<{ key: string; tab: Tab; panel: Panel | null } | null>(null);
  const here = open?.key === accountKey ? open : null;
  const tab = here?.tab ?? 'home';
  const panel = here?.panel ?? null;
  const go = useCallback(
    (next: Tab) => setOpen({ key: accountKey, tab: next, panel: null }),
    [accountKey],
  );
  const goHome = useCallback(() => go('home'), [go]);
  const show = (next: Panel) => setOpen({ key: accountKey, tab, panel: next });
  const openRecord = () => show({ kind: 'record' });
  const closePanel = useCallback(
    () => setOpen({ key: accountKey, tab, panel: null }),
    [accountKey, tab],
  );

  const [sending, setSending] = useState(false);

  // Notices: the number on the tab, and what a tapped notice opens. The lock still comes first.
  const [unread, setUnread] = useState<{ key: string; count: number | null } | null>(null);
  const refreshUnread = useCallback(() => {
    if (!userId) return;
    unreadCount().then(
      (count) => setUnread({ key: accountKey, count }),
      () => setUnread({ key: accountKey, count: null }),
    );
  }, [userId, accountKey]);
  const ready = Boolean(userId) && locked === false;
  useEffect(() => {
    if (!ready) return;
    refreshUnread();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshUnread();
    });
    return () => subscription.remove();
  }, [ready, refreshUnread]);
  useEffect(() => {
    if (!userId) return;
    return onNoticeOpened(() => go('notices'));
  }, [userId, go]);
  useEffect(() => (userId ? onNoticeReceived(refreshUnread) : undefined), [userId, refreshUnread]);
  const { startAccountCheck } = session;
  useEffect(() => {
    if (userId) void refreshPush(userId, startAccountCheck()).catch(() => undefined);
  }, [userId, account, startAccountCheck]);

  // Booking requests kept after a lost answer go out only while the app is open and unlocked (decision 10).
  useEffect(() => {
    if (!ready || !userId) return;
    openOutbox(userId);
    resetSending();
    const send = () => void sendOutbox(userId).catch(() => undefined);
    send();
    const timer = setInterval(send, 60_000);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') send();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [ready, userId]);

  // Android's Back: from the record to its tab, from a tab to the first one, then out of the app.
  useEffect(() => {
    // The booking screen goes back through its own steps first.
    if (!ready || panel?.kind === 'book' || (tab === 'home' && !panel) || tab === 'care') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panel) closePanel();
      else goHome();
      return true;
    });
    return () => subscription.remove();
  }, [ready, tab, panel, closePanel, goHome]);

  if (session.signOutState === 'failed')
    return (
      <SafeAreaView className="flex-1 bg-white">
        <View className="gap-4 px-6 pt-16">
          <Message tone="error">{t('mobile.app.signOutFailed')}</Message>
          <PrimaryButton label={t('mobile.auth.settings.signOut')} onPress={signOut} />
          <SecondaryButton label={t('mobile.app.staySignedIn')} onPress={session.dismissSignOut} />
          <Text className="text-sm text-ink-600">{t('mobile.app.stayHint')}</Text>
          <EmergencyLine />
        </View>
      </SafeAreaView>
    );
  if (session.signOutState === 'running')
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-white px-6">
        <ActivityIndicator />
        <Text accessibilityLiveRegion="polite" className="text-base text-ink-900">
          {t('mobile.app.signingOut')}
        </Text>
        <EmergencyLine />
      </View>
    );
  if (userId && locked === null && session.lockUnreadable) {
    return (
      <SafeAreaView className="flex-1 bg-white">
        <View className="gap-4 px-6 pt-16">
          <Message tone="error">{t('mobile.auth.lock.unreadable')}</Message>
          <PrimaryButton label={t('mobile.auth.lock.retry')} onPress={session.retryLock} />
          {/* A damaged setting never becomes readable again: signing in again clears it. */}
          <SecondaryButton label={t('mobile.auth.settings.signOut')} onPress={signOut} />
        </View>
      </SafeAreaView>
    );
  }
  if (userId === undefined || (userId && locked === null)) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator />
      </View>
    );
  }
  if (!userId) {
    const visitorTabs: TabItem<'home' | 'care'>[] = [
      { id: 'home', label: t('app.nav.signIn'), icon: 'user' },
      { id: 'care', label: t('app.nav.findCare'), icon: 'mapPin' },
    ];
    const showDirectory = tab === 'care';
    return (
      <View className="flex-1 bg-white">
        <View className="flex-1">
          {/* Stays mounted (hidden from sight, touch and screen readers): an SMS code can still be entered later. */}
          <View className="flex-1" style={showDirectory ? { display: 'none' } : undefined}>
            <SignInScreen
              linkFailed={session.linkFailed}
              onAction={session.clearLinkFailure}
              onOpenDirectory={() => go('care')}
            />
          </View>
          {showDirectory ? <DirectoryScreen onBack={goHome} startRequest={startRequest} /> : null}
        </View>
        <TabBar items={visitorTabs} active={showDirectory ? 'care' : 'home'} onChange={go} />
      </View>
    );
  }
  if (locked)
    return (
      <LockScreen
        // Keyed: a PIN typed for one account never stays on screen for another.
        key={account}
        userId={userId}
        startUnlock={startUnlock}
        startSignOut={session.startSignOut}
      />
    );
  const website = (path: string) =>
    void Linking.openURL(`${SITE_URL}/${i18n.language === 'en' ? 'en' : 'fr'}${path}`);
  const book = () => show({ kind: 'book', move: null });
  const count = unread?.key === accountKey ? unread.count : 0;
  const tabs: TabItem<Tab>[] = [
    { id: 'home', label: t('app.nav.home'), icon: 'home' },
    { id: 'appointments', label: t('app.nav.appointments'), icon: 'calendar' },
    { id: 'care', label: t('app.nav.findCare'), icon: 'mapPin' },
    {
      id: 'notices',
      label: t('app.nav.notifications'),
      icon: 'bell',
      badge: count,
      badgeLabel:
        count === null
          ? t('app.unreadUnknown')
          : count > 0
            ? t('mobile.app.unread', { count })
            : t('app.nav.notifications'),
    },
    { id: 'profile', label: t('mobile.app.me'), icon: 'user' },
  ];
  const screen =
    panel?.kind === 'record' ? (
      <RecordScreen key={account} userId={userId} onBack={closePanel} />
    ) : panel?.kind === 'health' ? (
      <HealthInfoScreen
        key={account}
        userId={userId}
        onBack={closePanel}
        onWebsite={() => website('/patient/content')}
      />
    ) : panel?.kind === 'messages' ? (
      <MessagesScreen
        key={`${account}:${panel.appointment.appointment_id}`}
        appointment={panel.appointment}
        onBack={closePanel}
      />
    ) : panel?.kind === 'book' ? (
      <BookScreen
        key={`${account}:${panel.move?.appointment_id ?? ''}`}
        userId={userId}
        move={panel.move}
        onClose={closePanel}
        onSent={() => go('appointments')}
        onBusy={setSending}
      />
    ) : tab === 'appointments' ? (
      <AppointmentsTab
        key={account}
        userId={userId}
        onBook={book}
        onMove={(a) => show({ kind: 'book', move: a })}
        onJoin={() => website('/patient/appointments')}
        onMessages={(a) => show({ kind: 'messages', appointment: a })}
      />
    ) : tab === 'care' ? (
      <DirectoryScreen onBack={goHome} startRequest={startRequest} />
    ) : tab === 'notices' ? (
      <NoticesTab key={account} onChanged={refreshUnread} />
    ) : tab === 'profile' ? (
      <ProfileTab
        key={account}
        userId={userId}
        onRecord={openRecord}
        onHealthInfo={() => show({ kind: 'health' })}
        onWebsite={() => website('/patient')}
        onSignOut={signOut}
        onLockChanged={session.applyLockSetting}
        startAccountCheck={startAccountCheck}
      />
    ) : (
      <HomeTab
        key={account}
        onAppointments={() => go('appointments')}
        onFindCare={() => go('care')}
        onNotices={() => go('notices')}
        onProfile={() => go('profile')}
        onRecord={openRecord}
        onBook={book}
      />
    );
  const content = (
    <View className="flex-1">
      <View className="flex-1">{screen}</View>
      <TabBar items={tabs} active={tab} onChange={go} disabled={sending} />
    </View>
  );

  // Not in the foreground (app switcher, permission prompt, call…) with the lock on: an opaque cover hides the
  // screen from sight, touch and screen readers until the lock decision is made. The screen stays mounted under it,
  // so a permission prompt does not lose a search; a real lock or sign-out (above) unmounts it.
  return (
    <View className="flex-1 bg-white">
      <View
        className="flex-1"
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        pointerEvents={covered ? 'none' : 'auto'}
      >
        {content}
      </View>
      {covered ? <View className="absolute inset-0 bg-white" /> : null}
    </View>
  );
}
