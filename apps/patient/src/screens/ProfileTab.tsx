import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Text, View } from 'react-native';

import { Card, LinkRow, TabScreen } from '../components/screen';
import { Message, PrimaryButton, SecondaryButton } from '../components/ui';
import { type PushState, pushState, turnOffPush, turnOnPush } from '../lib/push';
import { SecuritySettings } from './SecuritySettings';

/** Notices on this phone. The person turns them on here: the app never asks at the start. */
function PushSettings({
  userId,
  startAccountCheck,
}: {
  userId: string;
  startAccountCheck: () => () => boolean;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    pushState(userId).then(
      (s) => {
        if (current) setState(s);
      },
      () => {
        if (current) setState('off');
      },
    );
    return () => {
      current = false;
    };
  }, [userId]);

  async function change(run: () => Promise<PushState>) {
    if (busy) return;
    const sameAccount = startAccountCheck();
    setBusy(true);
    setFailed(false);
    try {
      const next = await run();
      if (sameAccount()) setState(next);
    } catch {
      if (sameAccount()) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink-900">
        {t('mobile.app.push.title')}
      </Text>
      <Text className="text-sm text-ink-600">{t('mobile.app.push.text')}</Text>
      {state === 'on' ? <Message tone="info">{t('mobile.app.push.on')}</Message> : null}
      {state === 'unavailable' ? (
        <Message tone="error">{t('mobile.app.push.unavailable')}</Message>
      ) : null}
      {state === 'denied' ? <Message tone="error">{t('mobile.app.push.denied')}</Message> : null}
      {failed ? <Message tone="error">{t('mobile.auth.errors.tryAgain')}</Message> : null}
      {state === 'on' ? (
        <SecondaryButton
          label={t('mobile.app.push.turnOff')}
          disabled={busy}
          onPress={() =>
            void change(async () => {
              await turnOffPush(userId);
              return 'off';
            })
          }
        />
      ) : state === 'denied' ? (
        <SecondaryButton
          label={t('mobile.app.push.openSettings')}
          onPress={() => void Linking.openSettings()}
        />
      ) : state === 'off' || state === 'unavailable' ? (
        <PrimaryButton
          label={t('mobile.app.push.turnOn')}
          disabled={busy}
          onPress={() => void change(() => turnOnPush(userId, startAccountCheck()))}
        />
      ) : null}
    </Card>
  );
}

/** My record, notices on this phone, the app lock, the language and signing out. */
export function ProfileTab({
  userId,
  onRecord,
  onHealthInfo,
  onWebsite,
  onSignOut,
  onLockChanged,
  startAccountCheck,
}: {
  userId: string;
  onRecord: () => void;
  onHealthInfo: () => void;
  onWebsite: () => void;
  onSignOut: () => void;
  onLockChanged: (enabled: boolean) => void;
  startAccountCheck: () => () => boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <TabScreen title={t('app.nav.profile')}>
      <View className="gap-2">
        <LinkRow icon="file" label={t('mobile.record.open')} onPress={onRecord} />
        <LinkRow icon="globe" label={t('content.packs.title')} onPress={onHealthInfo} />
        <LinkRow
          icon="globe"
          label={t('mobile.switchLanguage')}
          onPress={() => void i18n.changeLanguage(i18n.language === 'fr' ? 'en' : 'fr')}
        />
        <LinkRow icon="user" label={t('mobile.app.website')} onPress={onWebsite} />
      </View>
      <PushSettings userId={userId} startAccountCheck={startAccountCheck} />
      <SecuritySettings
        onSignOut={onSignOut}
        onLockChanged={onLockChanged}
        userId={userId}
        startAccountCheck={startAccountCheck}
      />
      <Text className="text-xs text-ink-600">{t('site.footer.pilot')}</Text>
    </TabScreen>
  );
}
