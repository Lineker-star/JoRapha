import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';

/*
 * Assisted enrolment (Step 2.2), ONLINE ONLY until Steps 4.1-4.3: first look for the person among the patients of the
 * CHW's own catchments (api.find_possible_duplicates), then enrol. Enrolment needs proof of the person's consent, which
 * cannot be uploaded yet, so the screen says that enrolment cannot be completed. Nothing is saved on the phone.
 */

interface Match {
  patient_id: string;
  jorapha_id: string | null;
  family_name: string;
  given_names: string;
  birth_year: number | null;
  village: string | null;
  score: number;
}

export function EnrolScreen({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const [family, setFamily] = useState('');
  const [given, setGiven] = useState('');
  const [birth, setBirth] = useState('');
  const [village, setVillage] = useState('');
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [message, setMessage] = useState<'offline' | 'name' | 'date' | 'limited' | 'failed' | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  async function search() {
    // Old results never stay on screen next to a new search or an error (duplicate-record risk).
    setMatches(null);
    if (!family.trim() || !given.trim()) return setMessage('name');
    const typed = birth.trim();
    if (typed && !/^\d{4}-\d{2}-\d{2}$/.test(typed)) return setMessage('date');
    const date = typed || null;
    setBusy(true);
    setMessage(null);
    try {
      const { data, error } = await supabase.schema('api').rpc('find_possible_duplicates', {
        p_family_name: family.trim(),
        p_given_names: given.trim(),
        p_birth_date: date,
        p_village: village.trim() || null,
      });
      if (error) {
        // supabase-js returns a lost connection as an error without a code.
        setMessage(!error.code ? 'offline' : error.code === 'PT429' ? 'limited' : 'failed');
        return;
      }
      setMatches((data ?? []) as Match[]);
    } catch {
      setMessage('offline');
    } finally {
      setBusy(false);
    }
  }

  const input = 'min-h-12 rounded-xl border border-ink-200 px-4 text-base text-ink-900';
  return (
    <SafeAreaView className="flex-1 bg-white">
      <ScrollView
        contentContainerClassName="gap-4 px-4 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        <Pressable accessibilityRole="button" onPress={onBack} className="min-h-12 justify-center">
          <Text className="text-brand-700">{t('chw.enrol.back')}</Text>
        </Pressable>
        <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
          {t('chw.enrol.title')}
        </Text>
        <Text className="rounded-lg bg-amber-50 p-3 text-amber-900">
          {t('chw.enrol.onlineOnly')}
        </Text>
        <Text className="text-ink-600">{t('chw.enrol.searchFirst')}</Text>
        <TextInput
          accessibilityLabel={t('registration.fields.familyName')}
          placeholder={t('registration.fields.familyName')}
          value={family}
          onChangeText={(v) => {
            setFamily(v);
            setMatches(null);
          }}
          className={input}
        />
        <TextInput
          accessibilityLabel={t('registration.fields.givenNames')}
          placeholder={t('registration.fields.givenNames')}
          value={given}
          onChangeText={(v) => {
            setGiven(v);
            setMatches(null);
          }}
          className={input}
        />
        <TextInput
          accessibilityLabel={t('chw.enrol.birthDate')}
          placeholder={t('chw.enrol.birthDate')}
          value={birth}
          onChangeText={(v) => {
            setBirth(v);
            setMatches(null);
          }}
          keyboardType="numbers-and-punctuation"
          className={input}
        />
        <TextInput
          accessibilityLabel={t('registration.fields.village')}
          placeholder={t('registration.fields.village')}
          value={village}
          onChangeText={(v) => {
            setVillage(v);
            setMatches(null);
          }}
          className={input}
        />
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void search()}
          className="min-h-12 items-center justify-center rounded-xl bg-brand-600 px-5"
        >
          <Text className="text-base font-semibold text-white">{t('chw.enrol.search')}</Text>
        </Pressable>
        {message ? (
          <Text className="rounded-lg bg-red-50 p-3 text-red-900">
            {t(`chw.enrol.errors.${message}`)}
          </Text>
        ) : null}
        {matches ? (
          matches.length === 0 ? (
            <Text className="text-ink-900">{t('chw.enrol.noMatch')}</Text>
          ) : (
            <View className="gap-2">
              <Text className="font-semibold text-ink-900">{t('chw.enrol.matches')}</Text>
              {matches.map((m) => (
                <Text
                  key={m.patient_id}
                  className="rounded-lg border border-ink-200 p-3 text-ink-900"
                >
                  {[
                    `${m.given_names} ${m.family_name}`,
                    m.jorapha_id ?? '',
                    m.birth_year ? String(m.birth_year) : '',
                    m.village ?? '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ))}
              <Text className="text-ink-600">{t('chw.enrol.sameNoNew')}</Text>
            </View>
          )
        ) : null}
        <View className="gap-2 rounded-2xl border border-ink-200 p-4">
          <Text className="font-semibold text-ink-900">{t('chw.enrol.enrolTitle')}</Text>
          <Text className="text-ink-900">{t('chw.enrol.blocked')}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
