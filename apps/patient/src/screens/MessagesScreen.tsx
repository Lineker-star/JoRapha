import { MESSAGE_MAX, type MessageError, type Thread, type ThreadMessage } from '@jorapha/domain';
import { emergencyNotice, resolveLocale } from '@jorapha/i18n';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { inCameroon } from '../components/AppointmentCard';
import { BRAND, Icon } from '../components/Icon';
import { EmergencyLine } from '../components/screen';
import { Message, PrimaryButton, SecondaryButton } from '../components/ui';
import type { Appointment } from '../lib/appointments';
import {
  arrived,
  loadThread,
  type Pending,
  pendingFor,
  sendMessage,
  ThreadRefused,
} from '../lib/messages';
import { onNoticeReceived } from '../lib/push';
import { birthKey } from '../lib/record';
import { withLimit } from '../lib/withLimit';

/** New messages are read again this often while the screen is open (there is no live connection on the phone). */
const POLL_MS = 30_000;
const READ_LIMIT = 20_000;
/** The same rule as the database (0007): an E.164 number only, never a USSD or other code. */
const PHONE = /^\+[1-9][0-9]{6,14}$/;

const RELATIONSHIPS = new Set(['parent', 'legal_guardian', 'spouse', 'child', 'sibling', 'other']);

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent' }
  /** `body`: the text whose answer was lost; sending it again keeps its id. */
  | { kind: 'unconfirmed'; body: string }
  | { kind: 'refused'; error: Exclude<MessageError, 'tryAgain'> };

/**
 * The messages of one remote visit (Module 03). The safety notice and the person the visit is for are always shown
 * first. A message is shown as sent only once the server has answered; a lost answer keeps the text and its id, so
 * pressing Retry never posts it twice (OFF-004).
 */
export function MessagesScreen({
  appointment,
  onBack,
}: {
  appointment: Appointment;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const id = appointment.appointment_id;
  const [thread, setThread] = useState<Thread | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<'refused' | 'failed' | null>(null);
  const [loading, setLoading] = useState(false);
  const attempt = useRef(0);
  /** The text being sent and its id, kept until the server answers or the text changes. */
  const pending = useRef<Pending | null>(null);
  /** Set while a send is unconfirmed: the next read that shows it says it arrived. */
  const unconfirmed = useRef<Pending | null>(null);
  const [body, setBody] = useState('');
  const [state, setState] = useState<SendState>({ kind: 'idle' });

  const read = useCallback(() => {
    const current = ++attempt.current;
    withLimit(loadThread(id), READ_LIMIT).then(
      (next) => {
        if (current !== attempt.current) return;
        setThread(next);
        // An unconfirmed message that the thread now shows did arrive. A text typed since then is kept.
        const lost = unconfirmed.current;
        if (lost && arrived(next, lost)) {
          unconfirmed.current = null;
          if (pending.current === lost) pending.current = null;
          setBody((b) => (b.trim() === lost.body ? '' : b));
          setState((s) => (s.kind === 'unconfirmed' ? { kind: 'sent' } : s));
        }
        setAt(Date.now());
        setProblem(null);
        setLoading(false);
      },
      (error: unknown) => {
        if (current !== attempt.current) return;
        // A refusal hides the thread; a failed read keeps it, said to be out of date, with the time it was read.
        if (error instanceof ThreadRefused) setThread(null);
        setProblem(error instanceof ThreadRefused ? 'refused' : 'failed');
        setLoading(false);
      },
    );
  }, [id]);

  useEffect(() => {
    const counter = attempt;
    read();
    const timer = setInterval(read, POLL_MS);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    const stop = onNoticeReceived(read);
    return () => {
      counter.current++;
      clearInterval(timer);
      subscription.remove();
      stop();
    };
  }, [read]);

  const refresh = () => {
    setLoading(true);
    read();
  };

  async function send() {
    if (state.kind === 'sending' || body.trim() === '') return;
    const next = pendingFor(pending.current, body, () => Crypto.randomUUID());
    pending.current = next;
    unconfirmed.current = null;
    setState({ kind: 'sending' });
    const answer = await sendMessage(id, next);
    if (answer.done) {
      pending.current = null;
      setBody('');
      setState({ kind: 'sent' });
    } else if (answer.error === 'unconfirmed') {
      unconfirmed.current = next;
      setState({ kind: 'unconfirmed', body: next.body });
    } else {
      // Refused: nothing was stored under this id.
      pending.current = null;
      setState({ kind: 'refused', error: answer.error });
    }
    read();
  }

  const scroll = useRef<ScrollViewInstance>(null);
  const count = thread?.messages.length ?? 0;
  useEffect(() => {
    if (count > 0) scroll.current?.scrollToEnd({ animated: false });
  }, [count]);

  const notice = emergencyNotice(resolveLocale(i18n.language));
  const sender = (m: ThreadMessage) => {
    if (m.mine) return t('teleconsult.thread.you');
    const role =
      m.sender_side === 'caregiver' && m.relationship && RELATIONSHIPS.has(m.relationship)
        ? t('teleconsult.thread.caregiverOf').replace(
            '{relationship}',
            t(`teleconsult.thread.relationship.${m.relationship as 'parent'}`),
          )
        : t(`teleconsult.thread.side.${m.sender_side}`);
    return m.sender_name ? `${m.sender_name} (${role})` : role;
  };
  const time = (iso: string) =>
    inCameroon(iso, i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-brand-50">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="w-full max-w-3xl gap-4 self-center px-5 pb-10 pt-3"
          refreshControl={
            <RefreshControl
              refreshing={loading && thread !== null}
              onRefresh={refresh}
              tintColor={BRAND}
            />
          }
        >
          <SecondaryButton label={t('teleconsult.links.back')} onPress={onBack} />
          <Text accessibilityRole="header" className="text-3xl font-extrabold text-brand-950">
            {t('teleconsult.thread.title')}
          </Text>

          {/* The safety notice comes first, every time (Concept Note Module 03). */}
          <View
            accessibilityRole="summary"
            className="flex-row gap-3 rounded-2xl border border-red-300 bg-red-50 p-4"
          >
            <Icon name="alert" size={20} color="#991b1b" />
            <View className="flex-1 gap-1">
              <Text className="text-sm font-semibold text-red-900">
                {notice ?? t('teleconsult.banner.notEmergency')}
              </Text>
              {thread?.organization_phone && PHONE.test(thread.organization_phone) ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL(`tel:${thread.organization_phone}`)}
                >
                  <Text className="text-sm text-red-900">
                    {t('teleconsult.banner.facility').replace('{name}', thread.organization ?? '')}{' '}
                    <Text className="font-semibold underline">{thread.organization_phone}</Text>
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {problem === 'refused' ? (
            <Message tone="error">{t('teleconsult.load.notAllowed')}</Message>
          ) : null}
          {problem === 'failed' ? (
            <>
              <Message tone="error">{t('mobile.app.messages.loadFailed')}</Message>
              <SecondaryButton label={t('mobile.record.retry')} onPress={refresh} />
            </>
          ) : null}
          {!thread && !problem ? <ActivityIndicator color={BRAND} /> : null}

          {thread ? (
            <>
              {/* Who the visit is for: a helper must never write about the wrong person. */}
              <View className="gap-1 rounded-2xl border border-brand-200 bg-white p-4">
                <Text className="text-xs font-semibold uppercase text-brand-800">
                  {t('teleconsult.who.for')}
                </Text>
                <Text className="text-lg font-bold text-ink-900">
                  {[thread.patient.given_names, thread.patient.family_name]
                    .filter(Boolean)
                    .join(' ') || t('clinical.health.someone')}
                </Text>
                <Text className="text-sm text-ink-700">
                  {(() => {
                    const born = birthKey(
                      thread.patient.birth_date,
                      thread.patient.birth_date_precision,
                    );
                    return t(born.key as never, born.values);
                  })()}
                  {thread.patient.jorapha_id ? ` · ${thread.patient.jorapha_id}` : ''}
                </Text>
                <Text className="text-sm text-ink-700">
                  {t('teleconsult.thread.intro')
                    .replace('{clinician}', thread.clinician ?? '')
                    .replace('{organization}', thread.organization ?? '')}
                </Text>
              </View>
              <Text className="text-sm text-ink-700">{t('teleconsult.thread.notLive')}</Text>
              {at ? (
                <Text className="text-xs text-ink-600">
                  {t('mobile.app.messages.asOf', {
                    time: new Date(at).toLocaleTimeString(i18n.language, {
                      timeStyle: 'short',
                      timeZone: 'Africa/Douala',
                    }),
                  })}
                </Text>
              ) : null}

              <View accessibilityLabel={t('teleconsult.thread.label')} className="gap-3">
                {thread.messages.length === 0 ? (
                  <Text className="text-base text-ink-600">{t('teleconsult.thread.empty')}</Text>
                ) : (
                  thread.messages.map((m) => (
                    <View
                      key={m.id}
                      className={`max-w-[85%] gap-1 rounded-2xl p-3 ${
                        m.mine ? 'self-end bg-brand-200' : 'self-start bg-white'
                      }`}
                    >
                      <Text className="text-xs font-semibold text-ink-700">
                        {`${sender(m)} · ${time(m.created_at)}`}
                      </Text>
                      {m.body ? <Text className="text-base text-ink-900">{m.body}</Text> : null}
                      {m.attachment ? (
                        <View className="flex-row items-center gap-2">
                          <Icon name="file" size={16} color={BRAND} />
                          <Text className="flex-1 text-sm text-ink-700">
                            {t('mobile.app.messages.file', { name: m.attachment.name })}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ))
                )}
              </View>

              {thread.can_send ? (
                <View className="gap-3 rounded-3xl bg-white p-4">
                  <TextInput
                    accessibilityLabel={t('teleconsult.compose.label')}
                    placeholder={t('teleconsult.compose.label')}
                    placeholderTextColor="#475569"
                    multiline
                    maxLength={MESSAGE_MAX}
                    value={body}
                    editable={state.kind !== 'sending'}
                    onChangeText={(text) => {
                      setBody(text);
                      // A changed text is a new message: "not confirmed" belonged to the old one, and a later
                      // "sent" must never stand under a text that was not sent.
                      if (
                        state.kind === 'sent' ||
                        state.kind === 'refused' ||
                        (state.kind === 'unconfirmed' && text.trim() !== state.body)
                      )
                        setState({ kind: 'idle' });
                    }}
                    className="min-h-24 rounded-2xl border border-ink-200 bg-white px-4 py-3 text-base text-ink-900 focus:border-brand-600"
                    textAlignVertical="top"
                  />
                  {MESSAGE_MAX - body.length < 200 ? (
                    <Text className="text-xs text-ink-600">
                      {t('mobile.app.messages.count', { n: MESSAGE_MAX - body.length })}
                    </Text>
                  ) : null}
                  {state.kind === 'unconfirmed' ? (
                    <Message tone="error">{t('mobile.app.messages.unconfirmed')}</Message>
                  ) : null}
                  {state.kind === 'refused' ? (
                    <Message tone="error">{t(`teleconsult.errors.${state.error}`)}</Message>
                  ) : null}
                  {state.kind === 'sent' ? (
                    <Message tone="info">{t('mobile.app.messages.sent')}</Message>
                  ) : null}
                  <PrimaryButton
                    icon="message"
                    label={
                      state.kind === 'sending'
                        ? t('teleconsult.compose.sending')
                        : state.kind === 'unconfirmed' && state.body === body.trim()
                          ? t('teleconsult.compose.retry')
                          : t('teleconsult.compose.send')
                    }
                    disabled={state.kind === 'sending' || body.trim() === ''}
                    onPress={() => void send()}
                  />
                </View>
              ) : (
                <Text className="rounded-2xl bg-slate-100 p-4 text-sm text-ink-700">
                  {t('teleconsult.thread.closed')}
                </Text>
              )}
            </>
          ) : null}
          <EmergencyLine />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
