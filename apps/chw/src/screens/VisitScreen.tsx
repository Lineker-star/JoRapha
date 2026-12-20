import {
  type Answers,
  fieldsWithProblems,
  type FormField,
  formAnswersProblem,
  formDangerSigns,
  parseAnswer,
} from '@jorapha/domain';
import { usePowerSync, useQuery } from '@powersync/react-native';
import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackHandler,
  Linking,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formFor, organizationFor, parseReference, refreshReference } from '../lib/reference';
import { setStatus } from '../powersync/connector';

export interface VisitHousehold {
  id: string;
  name: string | null;
  catchment_id: string;
}

type Raw = Record<string, string | boolean | null>;

/**
 * Record a visit (Step 4.3). The form comes from the approved definition kept on the phone: only its fields exist,
 * so a CHW cannot record a diagnosis or a medicine (OFF-010). Danger signs are found on the phone with the same rules
 * as the server and lead to the escalation screen BEFORE saving: the visit being sent is never an emergency response.
 * Saved in one transaction: the queued visit (encrypted, insert-only), the local log and its "pending" state.
 */
export function VisitScreen({
  household,
  onDone,
}: {
  household: VisitHousehold;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const fr = i18n.language !== 'en';
  const db = usePowerSync();
  const { data: cache } = useQuery<{ json: string; saved_at: string }>(
    "SELECT json, saved_at FROM reference_cache WHERE id = 'current'",
  );
  const reference = parseReference(cache[0]?.json);
  const activities = useMemo(
    () => (reference?.activities ?? []).filter((a) => a.catchment_id === household.catchment_id),
    [reference, household.catchment_id],
  );
  const [activityCode, setActivityCode] = useState<string | null>(null);
  const activity = activities.find((a) => a.code === activityCode) ?? activities[0] ?? null;
  const form = reference && activity ? formFor(reference, activity) : null;
  // The facility of THIS household's catchment; none matching means the fallback instruction, never a guess.
  const organization = reference ? organizationFor(reference, household.catchment_id) : null;

  const [raw, setRaw] = useState<Raw>({});
  const [referral, setReferral] = useState(false);
  // The fields whose answer does not fit; empty when all fit.
  const [invalid, setInvalid] = useState<string[]>([]);
  // The danger signs the CHW has already been shown, so the escalation screen is not shown twice for the same ones.
  const [shown, setShown] = useState<string[]>([]);
  const [escalating, setEscalating] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Unanswered danger-sign questions must be confirmed as "not asked" before saving.
  const [unansweredDanger, setUnansweredDanger] = useState<string[] | null>(null);
  // Created once per visit: a double tap or a retry never saves a second visit.
  const [ids] = useState(() => ({ id: Crypto.randomUUID(), opId: Crypto.randomUUID() }));

  const label = (f: { label_fr: string; label_en: string }) => (fr ? f.label_fr : f.label_en);

  function answers(fields: FormField[]): Answers {
    const out: Answers = {};
    for (const field of fields) {
      const value = parseAnswer(field, raw[field.key] ?? null);
      if (value !== undefined) out[field.key] = value;
    }
    return out;
  }

  async function refresh() {
    setRefreshing(true);
    setRefreshFailed(false);
    const ok = await refreshReference(db).catch(() => false);
    setRefreshing(false);
    setRefreshFailed(!ok);
  }

  function review(confirmedUnanswered = false, seen: readonly string[] = shown) {
    if (!form || !activity || saving) return;
    const a = answers(form.fields);
    // Danger signs first, whatever else is missing or wrong: "act now" must never wait behind "check the answers".
    const signs = formDangerSigns(form.fields, a);
    if (signs.some((k) => !seen.includes(k))) {
      setShown(signs);
      // Usually wanted with danger signs; the CHW can still turn it off.
      setReferral(true);
      setEscalating(signs);
      return;
    }
    if (formAnswersProblem(form.fields, a)) {
      setInvalid(fieldsWithProblems(form.fields, a));
      return;
    }
    setInvalid([]);
    const unanswered = form.fields
      .filter((f) => f.danger && a[f.key] === undefined)
      .map((f) => f.key);
    if (unanswered.length > 0 && !confirmedUnanswered) {
      setUnansweredDanger(unanswered);
      return;
    }
    setUnansweredDanger(null);
    void save(signs);
  }

  async function save(danger: string[]) {
    if (!form || !activity || saving || saved) return;
    const { id, opId } = ids;
    const now = new Date().toISOString();
    setSaving(true);
    setSaveFailed(false);
    try {
      await db.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO visits (id, household_id, activity_code, form_id, answers, referral_requested,
           referral_facility_id, visited_at, client_created_at, op_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            household.id,
            activity.code,
            form.id,
            JSON.stringify(answers(form.fields)),
            referral ? 1 : 0,
            referral && organization ? organization.id : null,
            now,
            now,
            opId,
          ],
        );
        await tx.execute(
          `INSERT INTO visit_log (id, household_id, household_name, activity_code, danger_signs, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
          [id, household.id, household.name, activity.code, JSON.stringify(danger), now],
        );
        await setStatus(tx, id, 'pending', null, household.name, 'visit_sync_status');
      });
    } catch {
      // Nothing was written (one transaction): say so, the CHW can try again with the same ids.
      setSaving(false);
      setSaveFailed(true);
      return;
    }
    setSaving(false);
    setEscalating(null);
    setSaved(true);
  }

  /** Leaving a form with danger signs answered shows the danger-sign screen first: "act now" is never skipped. */
  const leave = () => {
    const signs = form && !saved ? formDangerSigns(form.fields, answers(form.fields)) : [];
    if (signs.some((k) => !shown.includes(k))) {
      setShown(signs);
      setReferral(true);
      setEscalating(signs);
    } else onDone();
  };
  // Android Back: from the danger-sign screen to the answers, otherwise the same as the Back button on screen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (saving) return true;
      if (escalating) setEscalating(null);
      else leave();
      return true;
    });
    return () => subscription.remove();
  });

  const back = (
    <Pressable
      testID="chw-visit-back"
      accessibilityRole="button"
      onPress={leave}
      className="min-h-12 justify-center"
    >
      <Text className="text-lg text-brand-700">{t('chw.visit.back')}</Text>
    </Pressable>
  );

  // ── Danger signs: escalation first, then the visit is saved ────────────────────────────────────
  if (escalating && form) {
    const signs = form.fields.filter((f) => escalating.includes(f.key));
    return (
      <SafeAreaView className="flex-1 bg-white">
        <ScrollView contentContainerClassName="gap-4 px-5 pb-10 pt-4">
          <Text accessibilityRole="header" className="text-2xl font-bold text-red-800">
            {t('chw.escalation.title')}
          </Text>
          <Text className="text-lg text-ink-900">{t('chw.escalation.intro')}</Text>
          {signs.map((f) => (
            <Text
              key={f.key}
              className="rounded-xl bg-red-50 p-3 text-lg font-semibold text-red-900"
            >
              {t('chw.visit.dangerSign', { label: label(f) })}
            </Text>
          ))}
          <Text className="text-lg font-semibold text-ink-900">{t('chw.escalation.go')}</Text>
          {organization ? (
            <View className="gap-2 rounded-xl border border-ink-200 p-4">
              <Text className="text-lg text-ink-900">
                {t('chw.escalation.facility', { name: organization.name })}
              </Text>
              {organization.phone ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void Linking.openURL(`tel:${organization.phone}`)}
                  className="min-h-12 items-center justify-center rounded-xl bg-red-700 px-5"
                >
                  <Text className="text-lg font-semibold text-white">
                    {t('chw.escalation.call', { phone: organization.phone })}
                  </Text>
                </Pressable>
              ) : (
                <Text className="text-lg text-red-800">{t('chw.escalation.noPhone')}</Text>
              )}
              <Text className="text-ink-600">
                {t('chw.escalation.phoneAsOf', {
                  date: new Date(organization.updated_at).toLocaleDateString(i18n.language),
                })}
              </Text>
            </View>
          ) : (
            <Text className="text-lg text-red-800">{t('chw.escalation.noPhone')}</Text>
          )}
          <Text className="text-ink-700">{t('chw.escalation.national')}</Text>
          <Text className="rounded-xl bg-amber-50 p-3 text-amber-900">
            {t('chw.escalation.notEmergency')}
          </Text>
          {saveFailed ? (
            <Text className="text-lg text-red-800">{t('chw.visit.saveFailed')}</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: saving }}
            disabled={saving}
            onPress={() => {
              setEscalating(null);
              review(false, escalating);
            }}
            className={`min-h-12 items-center justify-center rounded-xl px-5 ${saving ? 'bg-ink-300' : 'bg-brand-600'}`}
          >
            <Text className="text-lg font-semibold text-white">{t('chw.escalation.continue')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => setEscalating(null)}
            className="min-h-12 items-center justify-center rounded-xl border border-ink-200 px-5"
          >
            <Text className="text-lg text-ink-900">{t('chw.escalation.change')}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Saved: health advice of the form ────────────────────────────────────────────────────────
  if (saved) {
    const education = form ? (fr ? form.education_fr : form.education_en) : null;
    return (
      <SafeAreaView className="flex-1 bg-white">
        <ScrollView contentContainerClassName="gap-4 px-5 pb-10 pt-4">
          <Text
            testID="chw-visit-saved"
            className="rounded-xl bg-amber-50 p-3 text-lg text-amber-900"
          >
            {t('chw.visit.saved')}
          </Text>
          {education ? (
            <View className="gap-2 rounded-xl border border-ink-200 p-4">
              <Text accessibilityRole="header" className="text-xl font-semibold text-ink-900">
                {t('chw.visit.education')}
              </Text>
              <Text className="text-lg text-ink-900">{education}</Text>
            </View>
          ) : null}
          {back}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white">
      <ScrollView
        contentContainerClassName="gap-4 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        {back}
        <Text accessibilityRole="header" className="text-2xl font-bold text-ink-900">
          {t('chw.visit.title')}
        </Text>
        <Text className="text-lg text-ink-700">
          {t('chw.visit.household', { name: household.name ?? '' })}
        </Text>
        {cache[0] ? (
          <Text className="text-ink-600">
            {t('chw.visit.formsAsOf', {
              date: new Date(cache[0].saved_at).toLocaleString(i18n.language),
            })}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => void refresh()}
          disabled={refreshing}
          className="min-h-12 items-center justify-center rounded-xl border border-ink-200 px-5"
        >
          <Text className="text-base text-ink-900">
            {refreshing ? t('chw.visit.refreshing') : t('chw.visit.refresh')}
          </Text>
        </Pressable>
        {refreshFailed ? (
          <Text className="text-red-800">{t('chw.visit.refreshFailed')}</Text>
        ) : null}

        {!reference ? (
          <Text className="rounded-xl bg-amber-50 p-3 text-amber-900">
            {t('chw.visit.noReference')}
          </Text>
        ) : !activity || !form ? (
          <Text className="rounded-xl bg-amber-50 p-3 text-amber-900">
            {t('chw.visit.noActivity')}
          </Text>
        ) : (
          <>
            {activities.length > 1 ? (
              <View className="gap-2">
                <Text className="font-semibold text-ink-900">{t('chw.visit.chooseActivity')}</Text>
                <View className="flex-row flex-wrap gap-2">
                  {activities.map((a) => (
                    <Pressable
                      key={a.code}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: a.code === activity.code }}
                      onPress={() => {
                        setActivityCode(a.code);
                        setRaw({});
                        // Another form: its danger signs have not been shown yet.
                        setShown([]);
                      }}
                      className={`min-h-12 justify-center rounded-full px-4 ${a.code === activity.code ? 'bg-brand-600' : 'bg-ink-100'}`}
                    >
                      <Text className={a.code === activity.code ? 'text-white' : 'text-ink-900'}>
                        {label(a)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <Text className="text-xl font-semibold text-ink-900">
              {fr ? form.title_fr : form.title_en}
            </Text>
            {form.fields.map((field) => (
              <FieldInput
                key={field.key}
                field={field}
                label={label(field)}
                value={raw[field.key] ?? null}
                onChange={(value) => setRaw((r) => ({ ...r, [field.key]: value }))}
              />
            ))}
            <View className="min-h-12 flex-row items-center justify-between gap-3">
              <Text className="flex-1 text-lg text-ink-900">{t('chw.visit.referral')}</Text>
              <Switch
                accessibilityLabel={t('chw.visit.referral')}
                value={referral}
                onValueChange={setReferral}
              />
            </View>
            {invalid.length > 0 ? (
              <View className="gap-1 rounded-xl bg-red-50 p-3">
                <Text className="text-lg text-red-800">{t('chw.visit.invalid')}</Text>
                {form.fields
                  .filter((f) => invalid.includes(f.key))
                  .map((f) => (
                    <Text key={f.key} className="text-lg font-semibold text-red-800">
                      {label(f)}
                    </Text>
                  ))}
              </View>
            ) : null}
            {saveFailed ? (
              <Text className="text-lg text-red-800">{t('chw.visit.saveFailed')}</Text>
            ) : null}
            {unansweredDanger ? (
              <View className="gap-2 rounded-xl bg-amber-50 p-3">
                <Text className="text-lg text-amber-900">{t('chw.visit.unansweredDanger')}</Text>
                {form.fields
                  .filter((f) => unansweredDanger.includes(f.key))
                  .map((f) => (
                    <Text key={f.key} className="text-lg font-semibold text-amber-900">
                      {label(f)}
                    </Text>
                  ))}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => review(true)}
                  className="min-h-12 items-center justify-center rounded-xl border border-amber-700 px-5"
                >
                  <Text className="text-lg text-amber-900">{t('chw.visit.confirmUnanswered')}</Text>
                </Pressable>
              </View>
            ) : null}
            <Pressable
              testID="chw-visit-save"
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              onPress={() => review()}
              className={`min-h-12 items-center justify-center rounded-xl px-5 ${saving ? 'bg-ink-300' : 'bg-brand-600'}`}
            >
              <Text className="text-lg font-semibold text-white">{t('chw.visit.save')}</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** One field, large and with icons-free plain choices for low literacy: Yes / No / Not asked, numbers, choices. */
function FieldInput({
  field,
  label,
  value,
  onChange,
}: {
  field: FormField;
  label: string;
  value: string | boolean | null;
  onChange: (value: string | boolean | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const fr = i18n.language !== 'en';
  const option = (key: string, selected: boolean, text: string, next: string | boolean | null) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={() => onChange(next)}
      className={`min-h-12 min-w-20 items-center justify-center rounded-xl border px-4 ${selected ? 'border-brand-600 bg-brand-600' : 'border-ink-200'}`}
    >
      <Text className={`text-lg ${selected ? 'text-white' : 'text-ink-900'}`}>{text}</Text>
    </Pressable>
  );
  return (
    <View
      className={`gap-2 rounded-xl border p-3 ${field.danger ? 'border-red-300 bg-red-50/40' : 'border-ink-200'}`}
    >
      {field.danger ? (
        <Text className="text-sm font-semibold text-red-800">{t('chw.visit.dangerQuestion')}</Text>
      ) : null}
      <Text className="text-lg font-semibold text-ink-900">
        {label}
        {field.unit ? ` (${t('chw.visit.unit', { unit: field.unit })})` : ''}
      </Text>
      {field.type === 'boolean' ? (
        <View className="flex-row flex-wrap gap-2">
          {option('yes', value === true, t('chw.visit.yes'), true)}
          {option('no', value === false, t('chw.visit.no'), false)}
          {option('none', value === null, t('chw.visit.notAsked'), null)}
        </View>
      ) : field.type === 'choice' ? (
        <View className="flex-row flex-wrap gap-2">
          {(field.choices ?? []).map((c) =>
            option(
              c.value,
              value === c.value,
              fr ? c.label_fr : c.label_en,
              value === c.value ? null : c.value,
            ),
          )}
        </View>
      ) : (
        <>
          {field.type === 'text' ? (
            <Text className="text-ink-600">{t('chw.visit.noteScope')}</Text>
          ) : null}
          <TextInput
            accessibilityLabel={label}
            value={typeof value === 'string' ? value : ''}
            onChangeText={(text) => onChange(text)}
            keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'}
            maxLength={field.type === 'text' ? 500 : 10}
            multiline={field.type === 'text'}
            className="min-h-12 rounded-lg border border-ink-200 px-3 text-lg"
          />
        </>
      )}
    </View>
  );
}
