import { Image } from 'expo-image';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppSession } from '../src/lib/AppSession';
import { Message, PrimaryButton, SecondaryButton } from '../src/components/ui';
import { DirectoryScreen } from '../src/screens/DirectoryScreen';
import { LockScreen } from '../src/screens/LockScreen';
import { RecordScreen } from '../src/screens/RecordScreen';
import { SecuritySettings } from '../src/screens/SecuritySettings';
import { SignInScreen } from '../src/screens/SignInScreen';

const helloImage = require('../assets/images/hello.webp');

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const session = useAppSession();
  const { userId, locked, covered, account, startRequest, startUnlock, signOut } = session;
  // Belongs to one account: a sign-in, a sign-out or another account closes the directory. So does a failed e-mail
  // link, so that its message is seen.
  const directoryKey = `${account}:${session.linkFailures}`;
  const [directoryFor, setDirectoryFor] = useState<string | null>(null);
  const showDirectory = directoryFor === directoryKey;
  const openDirectory = () => setDirectoryFor(directoryKey);
  const closeDirectory = useCallback(() => setDirectoryFor(null), []);
  // "My record" also belongs to one account.
  const [recordFor, setRecordFor] = useState<string | null>(null);
  const showRecord = recordFor === directoryKey;
  const closeRecord = useCallback(() => setRecordFor(null), []);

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
    return (
      <View className="flex-1">
        {/* Stays mounted (hidden from sight, touch and screen readers): an SMS code can still be entered later. */}
        <View className="flex-1" style={showDirectory ? { display: 'none' } : undefined}>
          <SignInScreen
            linkFailed={session.linkFailed}
            onAction={session.clearLinkFailure}
            onOpenDirectory={openDirectory}
          />
        </View>
        {showDirectory ? (
          <DirectoryScreen onBack={closeDirectory} startRequest={startRequest} />
        ) : null}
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
  const nextLanguage = i18n.language === 'fr' ? 'en' : 'fr';
  const content = showDirectory ? (
    <DirectoryScreen onBack={closeDirectory} startRequest={startRequest} />
  ) : showRecord ? (
    <RecordScreen key={account} userId={userId} onBack={closeRecord} />
  ) : (
    <SafeAreaView className="flex-1 bg-white">
      <ScrollView contentContainerClassName="pb-10">
        <Image
          source={helloImage}
          accessibilityLabel={t('mobile.patient.imageAlt')}
          contentFit="cover"
          style={{ width: '100%', aspectRatio: 3 / 2 }}
        />
        <View className="gap-4 px-6 pt-6">
          <Text className="text-sm font-semibold uppercase tracking-widest text-brand-700">
            {t('common.appName')}
          </Text>
          <Text accessibilityRole="header" className="text-3xl font-bold text-ink-900">
            {t('mobile.patient.title')}
          </Text>
          <Text className="text-lg leading-7 text-ink-600">{t('mobile.patient.body')}</Text>
          <PrimaryButton
            label={t('mobile.record.open')}
            onPress={() => setRecordFor(directoryKey)}
          />
          <PrimaryButton label={t('directory.title')} onPress={openDirectory} />
          <SecuritySettings
            onSignOut={signOut}
            onLockChanged={session.applyLockSetting}
            key={account}
            userId={userId}
            startAccountCheck={session.startAccountCheck}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => void i18n.changeLanguage(nextLanguage)}
            className="mt-2 min-h-12 items-center justify-center rounded-xl bg-brand-600 px-5 active:bg-brand-700"
          >
            <Text className="text-base font-semibold text-white">{t('mobile.switchLanguage')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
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
