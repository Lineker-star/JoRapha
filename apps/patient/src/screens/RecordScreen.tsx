import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmergencyLine } from '../components/screen';
import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import {
  birthKey,
  isNetworkError,
  parseBirthDate,
  parseJoraphaId,
  parsePhone,
  type RecordError,
  recordErrorKey,
} from '../lib/record';
import { readRecordCopy, saveRecordCopy } from '../lib/recordCopyStore';
import { supabase } from '../lib/supabase';

/*
 * "My record" (Step 2.2), online only: every change goes straight to the database functions of migration 0023,
 * which decide what is allowed. Nothing is queued on the phone, and the screen says so when there is no connection.
 */

const PRECISIONS = ['exact', 'year_month', 'year', 'unknown'] as const;
const CHILD_PRECISIONS = ['exact', 'year_month', 'year'] as const;
const SEXES = ['female', 'male', 'other', 'unknown'] as const;
const ADULT_RELATIONSHIPS = [
  'spouse',
  'child',
  'sibling',
  'parent',
  'legal_guardian',
  'other',
] as const;
const ADULT_SCOPES = [
  'view_record',
  'view_results',
  'book_appointments',
  'manage_profile',
  'receive_notifications',
] as const;

interface Loaded {
  policy: {
    registration_enabled: boolean;
    privacy_notice_version: string | null;
    synthetic: boolean;
  } | null;
  person: {
    id: string;
    family_name: string;
    given_names: string;
    birth_date: string | null;
    birth_date_precision: string | null;
  } | null;
  patient: { id: string; jorapha_id: string | null } | null;
  consent: { id: string } | null;
  contacts: { id: string; name: string; phone: string }[];
  links: {
    as_caregiver: {
      id: string;
      status: string;
      effective: boolean;
      name: string | null;
      kind: string | null;
      valid_to: string | null;
      scopes: string[] | null;
    }[];
    requests: { id: string; requested_at: string }[];
    about_me: {
      id: string;
      type: 'request' | 'link';
      kind: string | null;
      caregiver: string;
      relationship: string | null;
      scopes: string[] | null;
      requested_at?: string | null;
      valid_to?: string | null;
    }[];
  };
}

function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: (v: T) => string;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((o) => (
        <Pressable
          key={o}
          accessibilityRole="radio"
          accessibilityState={{ checked: o === value }}
          onPress={() => onChange(o)}
          className={`min-h-12 justify-center rounded-xl border px-4 ${
            o === value ? 'border-brand-600 bg-brand-50' : 'border-ink-200'
          }`}
        >
          <Text className="text-base text-ink-900">{label(o)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3 rounded-2xl border border-ink-200 p-4">
      <Text accessibilityRole="header" className="text-xl font-semibold text-ink-900">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** One id per request, kept for a retry and renewed after a success (OFF-004). */
function useRequestId(): [string, () => void] {
  const [id, setId] = useState(() => Crypto.randomUUID());
  return [id, () => setId(Crypto.randomUUID())];
}

export function RecordScreen({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Loaded | null>(null);
  /** Reading the record failed: no connection, or another reason. Says nothing about saved changes. */
  const [loadState, setLoadState] = useState<'offline' | 'failed' | null>(null);
  const [error, setError] = useState<RecordError | null>(null);
  /** saved: the server confirmed. unconfirmed: the answer was lost, so it may or may not be saved. */
  const [writeState, setWriteState] = useState<'saved' | 'unconfirmed' | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set when the screen shows the offline copy instead of the server's answer: the date it was read. */
  const [copyDate, setCopyDate] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const policy = await supabase
        .schema('patient')
        .from('registration_policy')
        .select('registration_enabled, privacy_notice_version, synthetic')
        .maybeSingle();
      const person = await supabase
        .schema('identity')
        .from('person')
        .select('id, family_name, given_names, birth_date, birth_date_precision')
        .eq('user_account_id', userId)
        .maybeSingle();
      if (policy.error || person.error) throw policy.error ?? person.error;
      const patient = person.data
        ? await supabase
            .schema('patient')
            .from('patient')
            .select('id, jorapha_id')
            .eq('person_id', person.data.id)
            .eq('status', 'active')
            .maybeSingle()
        : { data: null, error: null };
      if (patient.error) throw patient.error;
      let consent: Loaded['consent'] = null;
      let contacts: Loaded['contacts'] = [];
      let links: Loaded['links'] = { as_caregiver: [], requests: [], about_me: [] };
      if (patient.data) {
        const now = new Date().toISOString();
        const [c, e, l] = await Promise.all([
          supabase
            .schema('patient')
            .from('consent')
            .select('id')
            .eq('patient_id', patient.data.id)
            .eq('purpose', 'platform_care')
            .eq('status', 'active')
            .is('recipient_organization_id', null)
            .is('recipient_practitioner_role_id', null)
            .or(`period_end.is.null,period_end.gt.${now}`)
            .limit(1)
            .maybeSingle(),
          supabase
            .schema('patient')
            .from('emergency_contact')
            .select('id, name, phone')
            .eq('patient_id', patient.data.id)
            .eq('status', 'active'),
          supabase.schema('api').rpc('my_care_links'),
        ]);
        if (c.error || e.error || l.error) throw c.error ?? e.error ?? l.error;
        consent = c.data;
        contacts = e.data;
        links = l.data as Loaded['links'];
      }
      const loaded: Loaded = {
        policy: policy.data,
        person: person.data,
        patient: patient.data,
        consent,
        contacts,
        links,
      };
      setData(loaded);
      setCopyDate(null);
      setLoadState(null);
      void saveRecordCopy(userId, loaded);
    } catch (failure) {
      const offline = isNetworkError(failure);
      setLoadState(offline ? 'offline' : 'failed');
      if (offline) {
        // Offline: show the last copy read online, with its date, never as current (Step 4.2).
        const copy = await readRecordCopy<Loaded>(userId);
        if (copy) {
          setData(copy.data);
          setCopyDate(copy.savedAt);
        }
      }
    }
  }, [userId]);

  useEffect(() => {
    // Started after the first render, so the loading state is shown first.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  /** Runs one database function; on success, reloads. Returns whether it worked. */
  async function run(fn: string, args: Record<string, unknown>): Promise<boolean> {
    // The offline copy is read-only: no change is made against data that may be out of date.
    if (busy || copyDate) return false;
    setBusy(true);
    setError(null);
    setWriteState(null);
    try {
      const { error: failure } = await supabase.schema('api').rpc(fn, args);
      if (failure) {
        // A lost answer is not a refusal: the change may have been saved. The kept request id makes a retry safe.
        if (isNetworkError(failure)) setWriteState('unconfirmed');
        else setError(recordErrorKey(failure));
        return false;
      }
      setWriteState('saved');
      await load();
      return true;
    } catch {
      setWriteState('unconfirmed');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const scopeList = (scopes: string[] | null) =>
    (scopes ?? []).map((sc) => String(t(`registration.scope.${sc}` as never))).join(', ') || '—';

  const header = (
    <View className="gap-3">
      <SecondaryButton label={t('mobile.record.back')} onPress={onBack} />
      <Text accessibilityRole="header" className="text-3xl font-extrabold text-brand-950">
        {t('registration.title')}
      </Text>
      {loadState ? (
        <Message tone="error">
          {t(loadState === 'offline' ? 'mobile.record.offline' : 'mobile.record.loadFailed')}
        </Message>
      ) : null}
      {copyDate ? (
        <Message tone="info">
          {t('sync.offlineCopy', {
            date: copyDate.toLocaleString(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: 'Africa/Douala',
            }),
          })}
        </Message>
      ) : null}
      {loadState && data ? (
        <SecondaryButton label={t('mobile.record.retry')} onPress={() => void load()} />
      ) : null}
    </View>
  );

  // Kept below the scrolling content so the answer to a tap is seen wherever the form is.
  const status =
    error || writeState ? (
      <View className="border-t border-ink-200 bg-white px-6 py-3" accessibilityLiveRegion="polite">
        {error ? <Message tone="error">{t(`registration.errors.${error}`)}</Message> : null}
        {writeState === 'unconfirmed' ? (
          <Message tone="error">{t('mobile.record.unconfirmed')}</Message>
        ) : null}
        {writeState === 'saved' ? <Message tone="info">{t('registration.saved')}</Message> : null}
      </View>
    ) : null;

  if (!data) {
    return (
      <SafeAreaView className="flex-1 bg-brand-50">
        <View className="gap-4 px-6 pt-6">
          {header}
          {loadState ? null : <ActivityIndicator />}
          {loadState ? (
            <PrimaryButton label={t('mobile.record.retry')} onPress={() => void load()} />
          ) : null}
          <EmergencyLine />
        </View>
      </SafeAreaView>
    );
  }

  const version = data.policy?.privacy_notice_version ?? null;
  return (
    <SafeAreaView className="flex-1 bg-brand-50">
      <ScrollView
        contentContainerClassName="w-full max-w-3xl gap-5 self-center px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        {header}
        {data.policy?.synthetic ? (
          <Message tone="info">{t('registration.synthetic')}</Message>
        ) : null}
        <View
          className={`gap-5 ${copyDate ? 'opacity-60' : ''}`}
          pointerEvents={copyDate ? 'none' : 'auto'}
        >
          {!data.patient ? (
            data.policy?.registration_enabled && version ? (
              <RegisterForm version={version} language={i18n.language} run={run} busy={busy} />
            ) : (
              <Message tone="info">{t('registration.closed')}</Message>
            )
          ) : (
            <>
              <Section title={t('registration.profile.details')}>
                <Text className="text-lg font-medium text-ink-900">
                  {`${data.person?.given_names ?? ''} ${data.person?.family_name ?? ''}`}
                </Text>
                {(() => {
                  const b = birthKey(
                    data.person?.birth_date ?? null,
                    data.person?.birth_date_precision ?? null,
                  );
                  return (
                    <Text className="text-ink-900">
                      {String(t(b.key as never, b.values as never))}
                    </Text>
                  );
                })()}
                <Text className="font-mono text-lg text-ink-900" testID="jorapha-id">
                  {t('mobile.record.joraphaId', { id: data.patient.jorapha_id ?? '' })}
                </Text>
                <Text className="text-ink-600">{t('registration.profile.joraphaIdHint')}</Text>
                <Text className="text-ink-600">{t('mobile.record.correctOnWeb')}</Text>
              </Section>

              <Section title={t('registration.consent.title')}>
                <Text className="text-sm text-ink-600">
                  {t('registration.consent.legalReview')}
                </Text>
                <Text className="text-ink-900">{t('registration.consent.explain')}</Text>
                <ConsentToggle
                  patientId={data.patient.id}
                  consentId={data.consent?.id ?? null}
                  version={version}
                  run={run}
                  busy={busy}
                />
              </Section>

              <Section title={t('registration.contacts.title')}>
                <Text className="text-ink-600">{t('registration.contacts.hint')}</Text>
                {data.contacts.length === 0 ? (
                  <Text className="text-ink-900">{t('registration.contacts.none')}</Text>
                ) : null}
                {data.contacts.map((c) => (
                  <View key={c.id} className="gap-2">
                    <Text className="text-ink-900">{`${c.name} · ${c.phone}`}</Text>
                    <SecondaryButton
                      label={t('registration.contacts.remove')}
                      disabled={busy}
                      onPress={() => void run('end_emergency_contact', { p_contact_id: c.id })}
                    />
                  </View>
                ))}
                <ContactForm patientId={data.patient.id} run={run} busy={busy} />
              </Section>

              <Section title={t('registration.access.title')}>
                {data.links.about_me.length === 0 ? (
                  <Text className="text-ink-900">{t('registration.access.none')}</Text>
                ) : null}
                {data.links.about_me.map((l) =>
                  l.type === 'request' ? (
                    <View key={l.id} className="gap-2">
                      <Text className="text-ink-900">
                        {t('mobile.record.asks', { name: l.caregiver })}
                      </Text>
                      <Text className="text-ink-900">
                        {t('mobile.record.asksDetail', {
                          relationship: l.relationship
                            ? String(t(`registration.relationship.${l.relationship}` as never))
                            : '—',
                          scopes: scopeList(l.scopes),
                          date: (l.requested_at ?? '').slice(0, 10),
                        })}
                      </Text>
                      <PrimaryButton
                        label={t('mobile.record.allowSixMonths')}
                        disabled={busy}
                        onPress={() =>
                          void run('answer_caregiver_request', {
                            p_request_id: l.id,
                            p_approve: true,
                            p_months: 6,
                          })
                        }
                      />
                      <SecondaryButton
                        label={t('registration.access.decline')}
                        disabled={busy}
                        onPress={() =>
                          void run('answer_caregiver_request', {
                            p_request_id: l.id,
                            p_approve: false,
                          })
                        }
                      />
                    </View>
                  ) : (
                    <View key={l.id} className="gap-2">
                      <Text className="text-ink-900">
                        {t('mobile.record.canDo', {
                          name: l.caregiver,
                          scopes: scopeList(l.scopes),
                        })}
                      </Text>
                      {l.valid_to ? (
                        <Text className="text-ink-600">
                          {t('mobile.record.until', { date: l.valid_to.slice(0, 10) })}
                        </Text>
                      ) : null}
                      {l.kind === 'adult_approval' ? (
                        <SecondaryButton
                          label={t('registration.access.end')}
                          disabled={busy}
                          onPress={() =>
                            void run('end_caregiver_access', { p_link_id: l.id, p_reason: '' })
                          }
                        />
                      ) : null}
                    </View>
                  ),
                )}
              </Section>

              <Section title={t('registration.caregiver.title')}>
                {data.links.as_caregiver.map((l) => (
                  <Text key={l.id} className="text-ink-900">
                    {l.status === 'pending'
                      ? t('mobile.record.pendingChild', { name: l.name ?? '' })
                      : l.effective
                        ? t('mobile.record.helpingDetail', {
                            name: l.name ?? '',
                            scopes: scopeList(l.scopes),
                            date: (l.valid_to ?? '').slice(0, 10) || '—',
                          })
                        : l.status === 'rejected'
                          ? t('mobile.record.refused', { name: l.name ?? '' })
                          : t('registration.caregiver.ended')}
                  </Text>
                ))}
                {data.links.requests.map((r) => (
                  <Text key={r.id} className="text-ink-600">
                    {t('mobile.record.requestSent', { date: r.requested_at.slice(0, 10) })}
                  </Text>
                ))}
                {version && data.policy?.registration_enabled ? (
                  <ChildForm version={version} run={run} busy={busy} />
                ) : null}
                <AdultRequestForm run={run} busy={busy} />
              </Section>
            </>
          )}
        </View>
        <EmergencyLine />
      </ScrollView>
      {status}
    </SafeAreaView>
  );
}

type Run = (fn: string, args: Record<string, unknown>) => Promise<boolean>;

function RegisterForm({
  version,
  language,
  run,
  busy,
}: {
  version: string;
  language: string;
  run: Run;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [patientId, renewPatient] = useRequestId();
  const [key, renewKey] = useRequestId();
  const [family, setFamily] = useState('');
  const [given, setGiven] = useState('');
  const [birth, setBirth] = useState('');
  const [precision, setPrecision] = useState<(typeof PRECISIONS)[number]>('exact');
  const [sex, setSex] = useState<(typeof SEXES)[number]>('unknown');
  const [phone, setPhone] = useState('');
  const [village, setVillage] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [local, setLocal] = useState<string | null>(null);

  async function submit() {
    const date = parseBirthDate(birth);
    const tel = parsePhone(phone);
    if (!family.trim() || !given.trim()) return setLocal('registration.errors.nameRequired');
    if (date === null || (date === undefined) !== (precision === 'unknown'))
      return setLocal('registration.errors.birthDateInvalid');
    if (tel === null) return setLocal('registration.errors.phoneInvalid');
    if (!accepted) return setLocal('registration.errors.noticeRequired');
    setLocal(null);
    const ok = await run('register_patient', {
      p_patient_id: patientId,
      p_idempotency_key: key,
      p_family_name: family.trim(),
      p_given_names: given.trim(),
      p_birth_date: date ?? null,
      p_birth_date_precision: precision,
      p_sex: sex,
      p_phone: tel ?? null,
      p_village: village.trim() || null,
      p_district: null,
      p_region: null,
      p_preferred_language: language === 'en' ? 'en' : 'fr',
      p_privacy_notice_version: version,
    });
    if (ok) {
      renewPatient();
      renewKey();
    }
  }

  return (
    <Section title={t('registration.register.title')}>
      <Text className="text-ink-600">{t('registration.register.intro')}</Text>
      <Text className="text-ink-600">{t('registration.register.notProof')}</Text>
      <Field label={t('registration.fields.familyName')} value={family} onChangeText={setFamily} />
      <Field label={t('registration.fields.givenNames')} value={given} onChangeText={setGiven} />
      <Field
        label={t('mobile.record.birthDateHint')}
        value={birth}
        onChangeText={setBirth}
        keyboardType="numbers-and-punctuation"
      />
      <Text className="font-medium text-ink-900">{t('registration.fields.birthPrecision')}</Text>
      <Chips
        options={PRECISIONS}
        value={precision}
        onChange={setPrecision}
        label={(p) => t(`registration.precision.${p}`)}
      />
      <Text className="font-medium text-ink-900">{t('registration.fields.sex')}</Text>
      <Chips
        options={SEXES}
        value={sex}
        onChange={setSex}
        label={(s) => t(`registration.sex.${s}`)}
      />
      <Field
        label={t('registration.fields.phone')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      <Field label={t('registration.fields.village')} value={village} onChangeText={setVillage} />
      <View className="flex-row items-center gap-3">
        <Switch
          value={accepted}
          onValueChange={setAccepted}
          accessibilityLabel={t('mobile.record.accept', { version })}
        />
        <Text className="flex-1 text-ink-900">{t('mobile.record.accept', { version })}</Text>
      </View>
      {local ? <Message tone="error">{String(t(local as never))}</Message> : null}
      <PrimaryButton
        label={t('registration.register.submit')}
        disabled={busy}
        onPress={() => void submit()}
      />
    </Section>
  );
}

function ConsentToggle({
  patientId,
  consentId,
  version,
  run,
  busy,
}: {
  patientId: string;
  consentId: string | null;
  version: string | null;
  run: Run;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [requestId, renew] = useRequestId();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  if (!consentId) {
    return (
      <View className="gap-2">
        <Text className="font-medium text-ink-900">{t('registration.consent.off')}</Text>
        {version ? (
          <PrimaryButton
            label={t('registration.consent.give')}
            disabled={busy}
            onPress={() =>
              void run('record_consent', {
                p_consent_id: requestId,
                p_patient_id: patientId,
                p_purpose: 'platform_care',
                p_policy_text_version: version,
              }).then((ok) => ok && renew())
            }
          />
        ) : null}
      </View>
    );
  }
  return (
    <View className="gap-2">
      <Text className="font-medium text-ink-900">{t('mobile.record.sharingOn')}</Text>
      <Text className="text-ink-600">{t('registration.consent.withdrawHint')}</Text>
      <Field label={t('registration.fields.reason')} value={reason} onChangeText={setReason} />
      {missing ? <Message tone="error">{t('registration.errors.reasonRequired')}</Message> : null}
      <SecondaryButton
        label={t('registration.consent.withdraw')}
        disabled={busy}
        onPress={() => {
          if (!reason.trim()) return setMissing(true);
          setMissing(false);
          void run('withdraw_consent', {
            p_consent_id: consentId,
            p_withdrawal_id: requestId,
            p_reason: reason.trim(),
          }).then((ok) => ok && renew());
        }}
      />
    </View>
  );
}

function ContactForm({ patientId, run, busy }: { patientId: string; run: Run; busy: boolean }) {
  const { t } = useTranslation();
  const [contactId, renew] = useRequestId();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [local, setLocal] = useState<string | null>(null);
  return (
    <View className="gap-2">
      <Field label={t('registration.fields.name')} value={name} onChangeText={setName} />
      <Field
        label={t('registration.fields.phone')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      {local ? <Message tone="error">{String(t(local as never))}</Message> : null}
      <SecondaryButton
        label={t('registration.contacts.add')}
        disabled={busy}
        onPress={() => {
          const tel = parsePhone(phone);
          if (!name.trim()) return setLocal('registration.errors.nameRequired');
          if (!tel) return setLocal('registration.errors.phoneInvalid');
          setLocal(null);
          void run('add_emergency_contact', {
            p_contact_id: contactId,
            p_patient_id: patientId,
            p_name: name.trim(),
            p_phone: tel,
            p_relationship: null,
          }).then((ok) => {
            if (ok) {
              renew();
              setName('');
              setPhone('');
            }
          });
        }}
      />
    </View>
  );
}

function ChildForm({ version, run, busy }: { version: string; run: Run; busy: boolean }) {
  const { t } = useTranslation();
  const [patientId, renewPatient] = useRequestId();
  const [key, renewKey] = useRequestId();
  const [linkId, renewLink] = useRequestId();
  const [relationship, setRelationship] = useState<'parent' | 'legal_guardian'>('parent');
  const [family, setFamily] = useState('');
  const [given, setGiven] = useState('');
  const [birth, setBirth] = useState('');
  const [precision, setPrecision] = useState<(typeof CHILD_PRECISIONS)[number]>('exact');
  const [sex, setSex] = useState<(typeof SEXES)[number]>('unknown');
  const [local, setLocal] = useState<string | null>(null);
  return (
    <View className="gap-2 border-t border-ink-200 pt-3">
      <Text className="font-semibold text-ink-900">{t('registration.caregiver.addChild')}</Text>
      <Text className="text-ink-600">{t('registration.caregiver.addChildHint')}</Text>
      <Chips
        options={['parent', 'legal_guardian'] as const}
        value={relationship}
        onChange={setRelationship}
        label={(r) => t(`registration.relationship.${r}`)}
      />
      <Field label={t('registration.fields.familyName')} value={family} onChangeText={setFamily} />
      <Field label={t('registration.fields.givenNames')} value={given} onChangeText={setGiven} />
      <Field
        label={t('mobile.record.birthDateHint')}
        value={birth}
        onChangeText={setBirth}
        keyboardType="numbers-and-punctuation"
      />
      <Chips
        options={CHILD_PRECISIONS}
        value={precision}
        onChange={setPrecision}
        label={(p) => t(`registration.precision.${p}`)}
      />
      <Chips
        options={SEXES}
        value={sex}
        onChange={setSex}
        label={(s) => t(`registration.sex.${s}`)}
      />
      {local ? (
        <Message tone={local === 'mobile.record.childAdded' ? 'info' : 'error'}>
          {String(t(local as never))}
        </Message>
      ) : null}
      <SecondaryButton
        label={t('registration.caregiver.submitChild')}
        disabled={busy}
        onPress={() => {
          const date = parseBirthDate(birth);
          if (!family.trim() || !given.trim()) return setLocal('registration.errors.nameRequired');
          if (!date) return setLocal('registration.errors.birthDateRequired');
          setLocal(null);
          void run('register_dependant', {
            p_patient_id: patientId,
            p_idempotency_key: key,
            p_link_id: linkId,
            p_relationship: relationship,
            p_family_name: family.trim(),
            p_given_names: given.trim(),
            p_birth_date: date,
            p_birth_date_precision: precision,
            p_sex: sex,
            p_village: null,
            p_privacy_notice_version: version,
          }).then((ok) => {
            if (ok) {
              // New ids only with an empty form, so a second tap cannot create the same child twice.
              renewPatient();
              renewKey();
              renewLink();
              setFamily('');
              setGiven('');
              setBirth('');
              setLocal('mobile.record.childAdded');
            }
          });
        }}
      />
    </View>
  );
}

function AdultRequestForm({ run, busy }: { run: Run; busy: boolean }) {
  const { t } = useTranslation();
  const [requestId, renew] = useRequestId();
  const [joraphaId, setJoraphaId] = useState('');
  const [family, setFamily] = useState('');
  const [relationship, setRelationship] = useState<(typeof ADULT_RELATIONSHIPS)[number]>('spouse');
  const [scope, setScope] = useState<(typeof ADULT_SCOPES)[number]>('view_record');
  const [local, setLocal] = useState<string | null>(null);
  return (
    <View className="gap-2 border-t border-ink-200 pt-3">
      <Text className="font-semibold text-ink-900">{t('registration.caregiver.askAdult')}</Text>
      <Text className="text-ink-600">{t('registration.caregiver.askAdultHint')}</Text>
      <Field
        label={t('registration.caregiver.joraphaId')}
        value={joraphaId}
        onChangeText={(v) => {
          // Another person is another request: a kept id would make the server treat it as the earlier one.
          setJoraphaId(v);
          renew();
        }}
        autoCapitalize="characters"
      />
      <Field
        label={t('registration.caregiver.familyName')}
        value={family}
        onChangeText={(v) => {
          setFamily(v);
          renew();
        }}
      />
      <Chips
        options={ADULT_RELATIONSHIPS}
        value={relationship}
        onChange={setRelationship}
        label={(r) => t(`registration.relationship.${r}`)}
      />
      <Text className="font-medium text-ink-900">{t('registration.caregiver.scopes')}</Text>
      <Chips
        options={ADULT_SCOPES}
        value={scope}
        onChange={setScope}
        label={(s) => t(`registration.scope.${s}`)}
      />
      {local ? (
        <Message tone={local.endsWith('sent') ? 'info' : 'error'}>
          {String(t(local as never))}
        </Message>
      ) : null}
      <SecondaryButton
        label={t('registration.caregiver.submitAdult')}
        disabled={busy}
        onPress={() => {
          const id = parseJoraphaId(joraphaId);
          if (!id || !family.trim()) return setLocal('registration.errors.requestInvalid');
          setLocal(null);
          void run('request_caregiver_access', {
            p_request_id: requestId,
            p_jorapha_id: id,
            p_family_name: family.trim(),
            p_relationship: relationship,
            p_scopes: [scope],
          }).then((ok) => {
            if (ok) {
              renew();
              setLocal('registration.caregiver.sent');
            }
          });
        }}
      />
    </View>
  );
}
