import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { HealthMedia } from '../components/HealthMedia';
import { Card, TabScreen, useLoaded, useNow } from '../components/screen';
import { Message, SecondaryButton } from '../components/ui';
import {
  type HealthInfo,
  healthInfoCopyId,
  parseHealthInfo,
  shownPacks,
  tooOldToShow,
} from '../lib/healthInfo';
import { pruneMedia } from '../lib/healthMediaStore';
import { readRecordCopy, saveRecordCopy } from '../lib/recordCopyStore';
import { supabase } from '../lib/supabase';
import { withLimit } from '../lib/withLimit';

/** One answer: the list, and whether it is the copy saved on this phone (then never shown without saying so). */
interface Read {
  info: HealthInfo;
  saved: boolean;
}

/**
 * Health information approved by clinicians (Step 5.5): texts readable without a connection, with each pack's version
 * and expiry and each item's approval date. Recordings are listened to on the website for now.
 */
export function HealthInfoScreen({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language === 'en' ? 'en' : 'fr';
  const now = useNow();

  const read = useCallback(async (): Promise<Read> => {
    try {
      const { data, error } = await withLimit(
        Promise.resolve(supabase.schema('api').rpc('content_packs')),
        15_000,
      );
      const info = error ? null : parseHealthInfo(data);
      if (!info) throw new Error('content packs');
      // Replaces the whole saved list: a pack the server withdrew is gone from this phone too.
      void saveRecordCopy(healthInfoCopyId(userId), info);
      return { info, saved: false };
    } catch (error) {
      const copy = await readRecordCopy<unknown>(healthInfoCopyId(userId));
      const info = copy ? parseHealthInfo(copy.data) : null;
      if (!info) throw error;
      return { info, saved: true };
    }
  }, [userId]);
  const loaded = useLoaded(read);
  const answer = loaded.data;

  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(language === 'en' ? 'en-GB' : 'fr-FR', {
      dateStyle: 'medium',
      timeZone: 'Africa/Douala',
    });
  const moment = (iso: string) =>
    new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : 'fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    });
  const packs = answer ? shownPacks(answer.info, now, language) : [];
  const old = answer ? tooOldToShow(answer.info, now) : false;
  // Recordings kept on this phone stay only while their item may be shown (expired, withdrawn or replaced: deleted).
  const shownKey = packs.flatMap((p) => p.items.map((i) => `${i.id}:${i.sha256 ?? ''}`)).join('|');
  useEffect(() => {
    // A list too old or a wrong phone date shows nothing: the files stay until the list can be checked.
    if (answer && !old) pruneMedia(packs.flatMap((p) => p.items));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, answer !== null, old]);

  return (
    <TabScreen
      title={t('content.packs.title')}
      intro={t('content.packs.intro')}
      refreshing={loaded.loading && answer !== null}
      onRefresh={loaded.reload}
    >
      <SecondaryButton label={t('mobile.record.back')} onPress={onBack} />
      <Message tone="error">{t('scheduling.book.emergency')}</Message>
      {loaded.loading && !answer ? (
        <Message tone="info">{t('mobile.app.health.loading')}</Message>
      ) : null}
      {loaded.failed && !answer ? (
        <Message tone="error">{t('mobile.app.health.failed')}</Message>
      ) : null}
      {answer ? (
        <Text className="text-sm text-ink-600">
          {t(answer.saved ? 'mobile.app.health.savedCopy' : 'mobile.app.health.checkedAt', {
            date: moment(answer.info.checked_at),
          })}
        </Text>
      ) : null}
      {answer && old ? <Message tone="error">{t('mobile.app.health.tooOld')}</Message> : null}
      {answer && !old && packs.length === 0 ? (
        <Message tone="info">{t('content.packs.none')}</Message>
      ) : null}
      {packs.map(({ pack, items }) => (
        <Card key={pack.id}>
          <Text accessibilityRole="header" className="text-lg font-bold text-brand-950">
            {t('content.packs.heading').replace('{language}', t(`content.locale.${pack.locale}`))}
          </Text>
          <Text className="text-sm text-ink-600">
            {t('content.packs.meta')
              .replace('{version}', String(pack.version))
              .replace('{date}', day(pack.expires_at))}
          </Text>
          {pack.complete ? null : (
            <Text className="text-sm font-medium text-amber-900">
              {t('content.packs.incomplete')}
            </Text>
          )}
          {items.map((item) => (
            <View key={item.id} className="gap-1 border-t border-brand-100 pt-3">
              <Text className="text-base font-semibold text-ink-900">{item.title}</Text>
              <Text className="text-sm text-ink-600">
                {t('content.packs.approvedOn').replace('{date}', day(item.approved_on))}
              </Text>
              {item.body ? <Text className="text-base text-ink-900">{item.body}</Text> : null}
              {item.kind === 'text' ? null : <HealthMedia item={item} />}
            </View>
          ))}
        </Card>
      ))}
    </TabScreen>
  );
}
