import { usePowerSync, useQuery } from '@powersync/react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import {
  answerLines,
  dangerLabels,
  keptDangerSigns,
  type KeptVisitRow,
  parseKeptVisit,
  removalDate,
  sortKept,
} from '../lib/keptVisits';
import type { Reference } from '../lib/reference';

/**
 * Visits the server did not accept, with the answers the CHW entered (kept encrypted on this phone for 30 days). For a
 * supervisor to see, or to record the visit again. Removing them is the CHW's choice and is asked twice: they cannot be
 * brought back.
 */
export function KeptVisits({ reference }: { reference: Reference | null }) {
  const { t, i18n } = useTranslation();
  const db = usePowerSync();
  const { data: rows } = useQuery<KeptVisitRow>(
    `SELECT c.id, c.entity_id, c.payload, c.reason_code, c.created_at,
            (SELECT v.household_name FROM visit_log v WHERE v.id = c.entity_id) AS household_name,
            (SELECT v.danger_signs FROM visit_log v WHERE v.id = c.entity_id) AS danger_signs,
            (SELECT h.name_or_head || COALESCE(' – ' || h.village, '') FROM households h
              WHERE h.id = json_extract(c.payload, '$.household_id')) AS household_fallback
       FROM sync_conflict_copy c
      WHERE c.entity = 'visit'
      ORDER BY c.created_at DESC`,
  );
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (rows.length === 0) return null;
  const language = i18n.language === 'en' ? 'en' : 'fr';
  const words = {
    yes: t('chw.visit.yes'),
    no: t('chw.visit.no'),
    notAsked: t('chw.visit.notAsked'),
  };

  const when = (iso: string) =>
    new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : 'fr-FR', {
      timeZone: 'Africa/Douala',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const day = (date: Date) =>
    date.toLocaleDateString(language === 'en' ? 'en-GB' : 'fr-FR', {
      timeZone: 'Africa/Douala',
      dateStyle: 'medium',
    });
  const items = sortKept(
    rows.map((row) => {
      const kept = parseKeptVisit(row);
      const form = reference?.forms.find((f) => f.id === kept.formId) ?? null;
      const signs = keptDangerSigns(form, kept);
      return { kept, form, signs, keptAt: kept.keptAt, danger: signs.length > 0 };
    }),
  );

  async function remove(id: string) {
    setFailed(false);
    try {
      await db.execute('DELETE FROM sync_conflict_copy WHERE id = ?', [id]);
      setAsking(null);
    } catch {
      setFailed(true);
    }
  }

  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-xl font-semibold text-ink-900">
        {t('chw.kept.title')}
      </Text>
      <Text className="text-ink-700">{t('chw.kept.intro')}</Text>
      {items.map(({ kept, form, signs }) => {
        const removedOn = removalDate(kept.keptAt);
        const remedyKey = kept.reasonCode ? `sync.remedy.${kept.reasonCode}` : null;
        const shown = open === kept.id;
        return (
          <View key={kept.id} className="gap-2 rounded-xl border border-red-300 bg-red-50 p-3">
            {kept.reasonCode === 'ID_EXISTS' ? (
              <Text className="text-base font-bold text-red-800">
                {t('chw.kept.maybeOnServer')}
              </Text>
            ) : kept.referral ? (
              <Text className="text-base font-bold text-red-800">{t('chw.kept.referral')}</Text>
            ) : null}
            {signs.length > 0 ? (
              <Text className="text-base font-bold text-red-800">
                {t('chw.kept.danger', { signs: dangerLabels(form, signs, language).join(', ') })}
              </Text>
            ) : null}
            <Text className="text-base font-semibold text-ink-900">
              {kept.householdName ?? '—'}
            </Text>
            {kept.visitedAt ? (
              <Text className="text-ink-700">
                {t('chw.kept.visitedAt', { date: when(kept.visitedAt) })}
              </Text>
            ) : null}
            {form ? (
              <Text className="text-ink-700">
                {language === 'en' ? form.title_en : form.title_fr}
              </Text>
            ) : null}
            <Text className="text-red-800">
              {remedyKey && i18n.exists(remedyKey)
                ? t(remedyKey as never)
                : t('sync.reason.UNKNOWN')}
            </Text>
            {removedOn ? (
              <Text className="text-ink-700">
                {t('chw.kept.removedOn', { date: day(removedOn) })}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: shown }}
              onPress={() => setOpen(shown ? null : kept.id)}
              className="min-h-12 justify-center rounded-lg border border-ink-300 bg-white px-4"
            >
              <Text className="text-base font-semibold text-brand-800">
                {t(shown ? 'chw.kept.hide' : 'chw.kept.show')}
              </Text>
            </Pressable>
            {shown ? (
              <View className="gap-1 rounded-lg bg-white p-3">
                {answerLines(form, kept.answers, language, words, signs).map((line, i) => (
                  <Text
                    key={`${line.label}-${i}`}
                    className={line.danger ? 'font-semibold text-red-800' : 'text-ink-900'}
                  >
                    {line.danger ? `${t('chw.kept.dangerMark')} ` : null}
                    <Text className="font-semibold">{`${line.label}: `}</Text>
                    {line.value}
                  </Text>
                ))}
              </View>
            ) : null}
            {asking === kept.id ? (
              <View className="gap-2">
                <Text accessibilityLiveRegion="polite" className="font-semibold text-ink-900">
                  {t('chw.kept.removeQuestion')}
                </Text>
                {failed ? <Text className="text-red-800">{t('chw.kept.removeFailed')}</Text> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void remove(kept.id)}
                  className="min-h-12 justify-center rounded-lg bg-red-700 px-4"
                >
                  <Text className="text-base font-semibold text-white">
                    {t('chw.kept.removeConfirm')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAsking(null)}
                  className="min-h-12 justify-center rounded-lg border border-ink-300 bg-white px-4"
                >
                  <Text className="text-base text-ink-900">{t('chw.kept.keep')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setFailed(false);
                  setAsking(kept.id);
                }}
                className="min-h-12 justify-center rounded-lg border border-ink-300 bg-white px-4"
              >
                <Text className="text-base text-ink-900">{t('chw.kept.remove')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}
