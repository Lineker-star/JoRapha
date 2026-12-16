import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { BRAND, Icon } from '../components/Icon';
import { TabScreen, useLoaded } from '../components/screen';
import { Message, SecondaryButton } from '../components/ui';
import { loadNotices, markRead, type Notice } from '../lib/inbox';

/** The notices of this person, newest first. The details stay on the website or in the record, never in the notice. */
export function NoticesTab({ onChanged }: { onChanged: () => void }) {
  const { t, i18n } = useTranslation();
  const notices = useLoaded(loadNotices);
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);

  const text = (n: Notice) => {
    const key = `credentialing.notices.templates.${n.template_code}`;
    // A code this version does not know yet: the neutral sentence.
    const known = (
      i18n.exists(key) ? key : 'credentialing.notices.templates.other'
    ) as 'credentialing.notices.templates.other';
    const date = new Date(`${n.about_date}T12:00:00Z`).toLocaleDateString(i18n.language, {
      dateStyle: 'medium',
      timeZone: 'Africa/Douala',
    });
    // Shared with the website, whose placeholders are written {date}.
    return t(known).replace('{date}', date);
  };
  const open = (id: string) => {
    setFailed(false);
    markRead(id).then(
      () => {
        setRead((old) => new Set([...old, id]));
        onChanged();
      },
      () => setFailed(true),
    );
  };

  return (
    <TabScreen
      title={t('app.nav.notifications')}
      refreshing={notices.loading && notices.data !== null}
      onRefresh={() => {
        notices.reload();
        onChanged();
      }}
    >
      {failed ? <Message tone="error">{t('mobile.auth.errors.tryAgain')}</Message> : null}
      {notices.failed ? (
        <>
          <Message tone="error">{t('mobile.app.noticesFailed')}</Message>
          <SecondaryButton label={t('mobile.record.retry')} onPress={notices.reload} />
        </>
      ) : notices.data === null ? (
        <ActivityIndicator color={BRAND} />
      ) : notices.data.length === 0 ? (
        <Text className="text-base text-ink-600">{t('mobile.app.noNotices')}</Text>
      ) : (
        <View className="gap-3">
          {notices.data.map((n) => {
            const isNew = n.read_at === null && !read.has(n.id);
            return (
              <View
                key={n.id}
                className={`flex-row gap-3 rounded-2xl border p-4 ${isNew ? 'border-brand-500 bg-white' : 'border-brand-100 bg-brand-50'}`}
              >
                <Icon name="bell" size={22} color={isNew ? BRAND : '#94a3b8'} />
                <View className="flex-1 gap-1">
                  <Text className={`text-base text-ink-900 ${isNew ? 'font-semibold' : ''}`}>
                    {text(n)}
                  </Text>
                  {isNew ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${t('mobile.app.markRead')}: ${text(n)}`}
                      onPress={() => open(n.id)}
                      className="min-h-12 justify-center self-start"
                    >
                      <Text className="font-semibold text-brand-700">
                        {t('mobile.app.markRead')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </TabScreen>
  );
}
