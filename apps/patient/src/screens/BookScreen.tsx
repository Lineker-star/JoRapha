import {
  cameroonDate,
  cliniciansOf,
  matchesName,
  matchesSpecialty,
  type Slot,
  specialtiesOf,
  type Specialty,
} from '@jorapha/domain';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, BackHandler, Text, View } from 'react-native';

import { inCameroon } from '../components/AppointmentCard';
import { Chip, ClinicianCard, SlotDetails, TimeButton } from '../components/booking';
import { BRAND, Icon } from '../components/Icon';
import { Card, TabScreen, useLoaded } from '../components/screen';
import { Field, Message, PrimaryButton, SecondaryButton } from '../components/ui';
import type { Appointment } from '../lib/appointments';
import { freeTimesCopyId, usableFreeTimes } from '../lib/freeTimesCopy';
import { keepRequest } from '../lib/outboxStore';
import { readRecordCopy, saveRecordCopy } from '../lib/recordCopyStore';
import { withLimit } from '../lib/withLimit';
import {
  type Answer,
  createRequestIds,
  firstChoice,
  DAYS_AHEAD,
  loadFreeTimes,
  loadMoveTimes,
  loadPeople,
  type People,
  requestMove,
  requestVisit,
  SLOT_LIMIT,
} from '../lib/booking';

/**
 * Asking for a visit, or for another time for a confirmed one: clinician, time, details, then the request. The
 * clinician still has to answer, and the screen says so. Nothing is kept on the phone.
 */
export function BookScreen({
  userId,
  move,
  onClose,
  onSent,
  onBusy,
}: {
  userId: string;
  /** The confirmed visit to move. Its person, clinician and facility stay the same. */
  move: Appointment | null;
  onClose: () => void;
  onSent: () => void;
  /** A request is on its way: leaving now would hide its answer. */
  onBusy: (busy: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const moveId = move?.appointment_id ?? null;
  // Kept when a later reading fails: after a lost answer the same request must still be possible for the same person.
  const [known, setKnown] = useState<People>({ people: [], hidden: false });
  /**
   * One answer: the times, the people read with them, and when the times are the copy saved on this phone, the date
   * they were read. Taken together from the answer on screen, so an older read that is dropped leaves nothing behind
   * (saved times are never shown without their label).
   */
  const read = useCallback(async (): Promise<{
    slots: Slot[];
    people: People | null;
    savedAt: Date | null;
  }> => {
    if (moveId) return { slots: await loadMoveTimes(moveId), people: null, savedAt: null };
    try {
      const [slots, people] = await withLimit(
        Promise.all([loadFreeTimes(), loadPeople(userId)]),
        15_000,
      );
      // Kept for when there is no connection (decision 10): encrypted, for this account, erased at sign-out.
      void saveRecordCopy(freeTimesCopyId(userId), { slots, people });
      return { slots, people, savedAt: null };
    } catch (error) {
      const copy = await readRecordCopy<unknown>(freeTimesCopyId(userId));
      const usable = copy ? usableFreeTimes(copy.data, copy.savedAt, new Date()) : null;
      if (!copy || !usable) throw error;
      return { slots: usable.slots, people: usable.people, savedAt: copy.savedAt };
    }
  }, [moveId, userId]);
  const loaded = useLoaded(read);
  const savedAt = loaded.data?.savedAt ?? null;
  // The people of the answer on screen; kept when a later reading fails.
  const [seen, setSeen] = useState(loaded.data);
  if (loaded.data !== seen) {
    setSeen(loaded.data);
    if (loaded.data?.people) setKnown(loaded.data.people);
  }
  const [requests] = useState(() => createRequestIds());
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState<Specialty | null>(null);
  const [clinician, setClinician] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Slot | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** After a lost answer to a new request: kept on the phone to be sent again by itself, or not. */
  const [kept, setKept] = useState<boolean | null>(null);
  // Who the request was sent for, in words, as it was when it was sent.
  const [sentFor, setSentFor] = useState('');
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

  // Which times are still free is the server's answer: the phone's clock may be wrong.
  const all = loaded.data?.slots ?? [];
  const { people, hidden } = known;
  // Never replaced by somebody else when the list is read again (wrong-patient risk).
  const person = people.find((p) => p.patientId === patientId);
  const sent = answer?.done === true;
  const unconfirmed = answer !== null && !answer.done && answer.error === 'unconfirmed';

  const choose = (slot: Slot) => {
    setChosen(slot);
    setAnswer(null);
    setPatientId(firstChoice(people, patientId));
  };
  const back = useCallback(() => {
    if (busy) return;
    if (sent) onSent();
    else if (chosen) {
      setChosen(null);
      setAnswer(null);
    } else if (clinician) setClinician(null);
    else onClose();
  }, [busy, chosen, sent, clinician, onSent, onClose]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back]);

  async function send(slot: Slot) {
    const target = move ? move.appointment_id : person?.patientId;
    if (busy || !target) return;
    const what = `${slot.slot_id}:${target}`;
    setBusy(true);
    setAnswer(null);
    setKept(null);
    setSentFor(
      (move ? move.mine : person?.isSelf)
        ? t('mobile.app.forMe')
        : t('mobile.app.forWho', {
            name: (move ? move.patient_name : person?.name) ?? t('mobile.app.booking.someone'),
          }),
    );
    const ids = requests.of(what);
    const result = await (move ? requestMove : requestVisit)(slot, target, ids);
    requests.settle(what, result);
    // A new request without an answer is kept with the same ids and sent again by itself (decision 10). A move is
    // not: it is asked again here.
    if (!move && person && !result.done && result.error === 'unconfirmed')
      setKept(
        await keepRequest(userId, {
          slot,
          patientId: person.patientId,
          ids,
          forWho: person.isSelf ? null : (person.name ?? t('mobile.app.booking.someone')),
        }),
      );
    setBusy(false);
    setAnswer(result);
    // Taken, or another price: what was shown is out of date.
    if (!result.done && result.error !== 'unconfirmed') loaded.reload();
  }

  // Saved times are dated and said to be possibly taken since: never shown as current (RULE-08).
  const savedNotice = savedAt ? (
    <Message tone="info">
      {t('mobile.app.booking.savedTimes', {
        date: inCameroon(savedAt.toISOString(), i18n.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      })}
    </Message>
  ) : null;
  const title = t(move ? 'scheduling.move.title' : 'scheduling.book.title');
  const when = (iso: string, options: Intl.DateTimeFormatOptions) =>
    inCameroon(iso, i18n.language, options);
  const emergency = (
    <View className="flex-row gap-2 rounded-2xl bg-orange-50 p-4">
      <Icon name="alert" size={20} color="#c2410c" />
      <Text className="flex-1 text-sm font-semibold text-orange-700">
        {t('scheduling.book.emergency')}
      </Text>
    </View>
  );

  if (sent)
    return (
      <TabScreen key="sent" title={title}>
        <Card>
          <Text accessibilityLiveRegion="polite" className="text-xl font-extrabold text-brand-950">
            {t('scheduling.book.sent')}
          </Text>
          <Text className="text-base font-bold text-ink-900">{sentFor}</Text>
          {/* Not confirmed yet, and it says so. */}
          <Text className="text-base text-ink-900">
            {t(move ? 'scheduling.move.sentText' : 'scheduling.book.sentText')}
          </Text>
          <PrimaryButton
            icon="calendar"
            label={t('scheduling.appointments.title')}
            onPress={onSent}
          />
        </Card>
      </TabScreen>
    );

  if (chosen) {
    // As last read: after "the price has changed" the new price is the one shown, and the one sent (RULE-08).
    const slot = all.find((x) => x.slot_id === chosen.slot_id) ?? chosen;
    return (
      <TabScreen key="details" title={title}>
        <SecondaryButton label={t('mobile.record.back')} onPress={back} disabled={busy} />
        <Card>
          {move ? (
            <Text className="text-sm text-ink-600">
              {t('scheduling.move.instead').replace(
                '{when}',
                when(move.starts_at, { dateStyle: 'full', timeStyle: 'short' }),
              )}
            </Text>
          ) : null}
          <SlotDetails slot={slot} />
          {move ? (
            <Text className="text-base font-bold text-ink-900">
              {move.mine
                ? t('mobile.app.forMe')
                : t('mobile.app.forWho', { name: move.patient_name ?? '' })}
            </Text>
          ) : people.length === 0 ? (
            <Message tone="error">
              {t(loaded.failed ? 'mobile.app.booking.timesFailed' : 'scheduling.book.noPatient')}
            </Message>
          ) : (
            <View accessibilityRole="radiogroup" className="gap-2">
              <Text className="text-base font-bold text-ink-900">
                {t('scheduling.book.forWhom')}
              </Text>
              {people.map((p) => (
                <Chip
                  key={p.patientId}
                  label={
                    p.isSelf
                      ? t('scheduling.book.myself')
                      : (p.name ?? t('mobile.app.booking.someone'))
                  }
                  selected={person?.patientId === p.patientId}
                  onPress={() => {
                    // Not while a request is on its way: its answer would be read as another person's.
                    if (busy) return;
                    setPatientId(p.patientId);
                    setAnswer(null);
                  }}
                />
              ))}
            </View>
          )}
          {hidden && !move ? (
            <Message tone="info">{t('mobile.app.booking.someHidden')}</Message>
          ) : null}
          <Text className="text-sm text-ink-600">
            {t(move ? 'scheduling.move.note' : 'scheduling.book.confirmNote')}
          </Text>
          {savedNotice}
          {answer && !answer.done ? (
            <Message tone="error">
              {answer.error === 'unconfirmed'
                ? t(
                    kept === true
                      ? 'mobile.app.outbox.queued'
                      : kept === false
                        ? 'mobile.app.outbox.notKept'
                        : 'mobile.app.booking.unconfirmed',
                  )
                : t(`scheduling.errors.${answer.error}`)}
            </Message>
          ) : null}
          <PrimaryButton
            label={t(
              unconfirmed
                ? 'mobile.app.booking.sendAgain'
                : move
                  ? 'scheduling.move.submit'
                  : 'scheduling.book.submit',
            )}
            disabled={busy || (!move && !person)}
            onPress={() => void send(slot)}
          />
          {busy ? <ActivityIndicator color={BRAND} /> : null}
        </Card>
        {emergency}
      </TabScreen>
    );
  }

  const asOf =
    savedNotice ??
    (loaded.at !== null ? (
      <Text className="text-xs text-ink-600">
        {t('scheduling.book.asOf').replace(
          '{time}',
          when(new Date(loaded.at).toISOString(), { dateStyle: 'medium', timeStyle: 'short' }),
        )}
      </Text>
    ) : null);

  // A move has one clinician: straight to their times.
  const only = move ? (all[0]?.practitioner_id ?? null) : clinician;
  const times = () => {
    const theirs = all.filter((s) => s.practitioner_id === only);
    const days = [...new Set(theirs.map((s) => cameroonDate(Date.parse(s.starts_at))))];
    const severalPlaces = new Set(theirs.map((s) => s.organization_name)).size > 1;
    return (
      <>
        <Text accessibilityRole="header" className="text-xl font-extrabold text-brand-950">
          {theirs[0]?.practitioner_name ?? t('scheduling.book.clinician')}
        </Text>
        {asOf}
        {theirs.length === 0 ? (
          <Text className="text-base text-ink-900">{t('scheduling.book.search.noMatch')}</Text>
        ) : null}
        {days.map((d) => {
          const rows = theirs.filter((s) => cameroonDate(Date.parse(s.starts_at)) === d);
          return (
            <View key={d} className="gap-2">
              <Text accessibilityRole="header" className="text-base font-bold text-ink-900">
                {when(rows[0]?.starts_at ?? d, { dateStyle: 'full' })}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {rows.map((s) => (
                  <TimeButton
                    key={s.slot_id}
                    slot={s}
                    withDay={false}
                    withPlace={severalPlaces}
                    onPress={() => choose(s)}
                  />
                ))}
              </View>
            </View>
          );
        })}
      </>
    );
  };

  const search = () => {
    const specialties = specialtiesOf(all);
    // Never filter by a specialty that has no button on screen.
    const filter = specialty !== null && specialties.includes(specialty) ? specialty : null;
    const cards = cliniciansOf(
      all.filter((s) => matchesName(s, query) && matchesSpecialty(s, filter)),
    );
    return (
      <>
        {/* Matched on the phone, over the times already loaded: what is typed is never sent. */}
        <Field
          label={t('scheduling.book.search.placeholder')}
          value={query}
          onChangeText={setQuery}
          maxLength={80}
          autoCorrect={false}
        />
        {specialties.length > 0 ? (
          <View className="gap-2">
            <Text className="text-base font-bold text-ink-900">
              {t('scheduling.book.search.specialty')}
            </Text>
            <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
              <Chip
                label={t('scheduling.book.search.allSpecialties')}
                selected={filter === null}
                onPress={() => setSpecialty(null)}
              />
              {specialties.map((code) => (
                <Chip
                  key={code}
                  label={t(`credentialing.specialties.${code}`)}
                  selected={filter === code}
                  onPress={() => setSpecialty(code)}
                />
              ))}
            </View>
            <Text className="text-xs text-ink-600">{t('scheduling.book.search.declaredNote')}</Text>
          </View>
        ) : null}
        {asOf}
        {(loaded.data?.slots.length ?? 0) >= SLOT_LIMIT ? (
          <Message tone="info">{t('mobile.app.booking.limited', { n: SLOT_LIMIT })}</Message>
        ) : null}
        {cards.length === 0 ? (
          <Text className="text-base text-ink-900">{t('scheduling.book.search.noMatch')}</Text>
        ) : null}
        {cards.map((c) => (
          <ClinicianCard
            key={c.id}
            clinician={c}
            onTime={(id) => {
              const slot = all.find((s) => s.slot_id === id);
              if (slot) choose(slot);
            }}
            onAll={() => setClinician(c.id)}
          />
        ))}
      </>
    );
  };

  return (
    <TabScreen
      key={only ?? 'search'}
      title={title}
      intro={t(move ? 'scheduling.move.intro' : 'scheduling.book.intro')}
      refreshing={loaded.loading && loaded.data !== null}
      onRefresh={loaded.reload}
    >
      <SecondaryButton label={t('mobile.record.back')} onPress={back} />
      {emergency}
      {loaded.failed ? (
        <>
          <Message tone="error">{t('mobile.app.booking.timesFailed')}</Message>
          <SecondaryButton label={t('mobile.record.retry')} onPress={loaded.reload} />
        </>
      ) : loaded.data === null ? (
        <ActivityIndicator color={BRAND} />
      ) : all.length === 0 ? (
        <>
          <Text className="text-base text-ink-900">
            {move
              ? t('scheduling.move.noTimesText')
              : t('mobile.app.booking.none', { days: DAYS_AHEAD })}
          </Text>
          {asOf}
        </>
      ) : only !== null ? (
        times()
      ) : (
        search()
      )}
    </TabScreen>
  );
}
