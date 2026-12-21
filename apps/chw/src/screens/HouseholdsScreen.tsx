import { usePowerSync, useQuery, useStatus } from '@powersync/react-native';
import { KNOWN_REASON_CODES, type ReasonCode, type SyncState } from '@jorapha/sync';
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isNetworkError } from '../lib/syncErrors';
import { markListVisible } from '../metrics';
import { setStatus } from '../powersync/connector';
import { getCipherVersion } from '../powersync/database';
import { parseReference } from '../lib/reference';
import { KeptVisits } from './KeptVisits';
import type { VisitHousehold } from './VisitScreen';

type Row = {
  id: string;
  catchment_id: string | null;
  name_or_head: string | null;
  village: string | null;
  member_count: number | null;
  lat: number | null;
  state: SyncState | null;
  reason_code: string | null;
};

const STATE_STYLE: Record<SyncState, string> = {
  pending: 'bg-amber-100 text-amber-900',
  syncing: 'bg-indigo-100 text-indigo-900',
  synced: 'bg-slate-200 text-slate-900',
  rejected: 'bg-red-100 text-red-900',
  conflict: 'bg-purple-100 text-purple-900',
};

export function HouseholdsScreen({
  onSignOut,
  onEnrol,
  onSyncNow,
  onVisit,
  onHealthInfo,
}: {
  onSignOut: () => void;
  onEnrol: () => void;
  /** Step 4.3: record a visit for this household. */
  onVisit: (household: VisitHousehold) => void;
  /** Manual "Sync now": ends any back-off and reconnects (Step 4.2). */
  onSyncNow: () => void;
  /** Step 5.5: health information approved by clinicians, readable offline. */
  onHealthInfo: () => void;
}) {
  const { t, i18n } = useTranslation();
  const db = usePowerSync();
  const status = useStatus();

  const { data: catchments } = useQuery<{ id: string; name: string }>(
    'SELECT id, name FROM catchments ORDER BY name',
  );
  // A row still in PowerSync's upload queue (ps_crud) is never shown as synced, whatever its status row says;
  // only rows the server sent us (not in the queue, no status) default to "synced". The queued ids are read once
  // (not once per household), which keeps the list fast with hundreds of households and a long queue.
  // A status row whose household is gone is listed only while it still needs attention: a synced household the
  // server no longer sends (deactivated, catchment reassigned) is not this CHW's to see any more.
  const { data: rows } = useQuery<Row>(
    `WITH q AS (SELECT DISTINCT json_extract(data, '$.id') AS id FROM ps_crud)
     SELECT h.id, h.catchment_id, h.name_or_head, h.village, h.member_count, h.lat,
            CASE
              WHEN h.id IN (SELECT id FROM q)
                THEN CASE WHEN s.state IN ('syncing', 'rejected', 'conflict') THEN s.state ELSE 'pending' END
              ELSE coalesce(s.state, 'synced')
            END AS state,
            s.reason_code
       FROM households h LEFT JOIN household_sync_status s ON s.id = h.id
     UNION ALL
     SELECT s.id, NULL, s.label, NULL, NULL, NULL, s.state, s.reason_code
       FROM household_sync_status s
      WHERE s.id NOT IN (SELECT id FROM households) AND s.state <> 'synced'
     ORDER BY 1`,
  );

  // Today's plan: what this CHW recorded today (local log), shown at the top.
  const { data: today } = useQuery<{ n: number }>(
    "SELECT count(*) AS n FROM visit_log WHERE date(created_at, 'localtime') = date('now', 'localtime')",
  );
  // My recent visits with their REAL sync state: a queued visit is never shown as synced (OFF-006); a refused visit
  // with danger signs comes first, in red, so it is never lost without the CHW knowing.
  const { data: recentVisits } = useQuery<{
    id: string;
    household_name: string | null;
    danger_signs: string | null;
    created_at: string;
    state: SyncState;
    reason_code: string | null;
  }>(
    `WITH q AS (SELECT DISTINCT json_extract(data, '$.id') AS id FROM ps_crud)
     SELECT v.id, v.household_name, v.danger_signs, v.created_at,
            CASE
              WHEN v.id IN (SELECT id FROM q)
                THEN CASE WHEN s.state IN ('syncing', 'rejected', 'conflict') THEN s.state ELSE 'pending' END
              ELSE coalesce(s.state, 'pending')
            END AS state,
            s.reason_code
       FROM visit_log v LEFT JOIN visit_sync_status s ON s.id = v.id
      ORDER BY (s.state = 'rejected' AND v.danger_signs <> '[]') DESC, v.created_at DESC
      LIMIT 20`,
  );
  const { data: referenceRow } = useQuery<{ json: string }>(
    "SELECT json FROM reference_cache WHERE id = 'current'",
  );
  const reviewOf = new Map(
    (parseReference(referenceRow[0]?.json)?.my_visits ?? []).map((m) => [m.id, m.review_status]),
  );
  const [chosenCatchmentId, setCatchmentId] = useState<string | null>(null);
  const catchmentId = chosenCatchmentId ?? catchments[0]?.id ?? null;
  const [name, setName] = useState('');
  const [village, setVillage] = useState('');
  const [members, setMembers] = useState('');
  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsFailed, setGpsFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saveMs, setSaveMs] = useState<number | null>(null);
  // Measured once, when the list screen first renders.
  const [coldStartMs] = useState<number | null>(() => markListVisible());
  const syncError = status.downloadError ?? status.uploadError;
  const syncFailing = Boolean(syncError);
  // No network is normal in the field: a calm notice, not the red failure banner.
  const offlineOnly = isNetworkError(syncError);
  const noCatchment = catchments.length === 0;
  // Unsent writes and kept conflict copies both block sign-out (see pendingUploads).
  const { data: queue } = useQuery<{ n: number }>(
    'SELECT (SELECT count(*) FROM ps_crud) + (SELECT count(*) FROM sync_conflict_copy) AS n',
  );
  const queued = queue[0]?.n ?? 0;
  const [signOutBlocked, setSignOutBlocked] = useState(false);

  function requestSignOut() {
    // Signing out erases the local database: never while writes are still waiting for the server.
    if (queued > 0) {
      setSignOutBlocked(true);
      return;
    }
    onSignOut();
  }

  async function captureGps() {
    setGpsFailed(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return setGpsFailed(true);
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPosition({ lat: fix.coords.latitude, lng: fix.coords.longitude });
    } catch {
      setGpsFailed(true);
    }
  }

  async function save() {
    if (!catchmentId) return; // the form explains why and the button is disabled
    const count = Number(members);
    if (
      name.trim().length === 0 ||
      members.trim().length === 0 ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > 100
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setSaveFailed(false);
    const id = Crypto.randomUUID();
    const started = performance.now();
    try {
      await db.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO households (id, catchment_id, name_or_head, village, lat, lng, member_count, client_created_at, op_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            catchmentId,
            name.trim(),
            village.trim() || null,
            position?.lat ?? null,
            position?.lng ?? null,
            count,
            new Date().toISOString(),
            Crypto.randomUUID(),
          ],
        );
        // Same transaction: a record can never exist locally without its "pending" state.
        await setStatus(tx, id, 'pending', null, name.trim());
      });
    } catch (error) {
      // Never fail silently: the CHW must know the record was NOT saved (the form keeps the values).
      // Only the error message is logged, never the household's data.
      console.warn('household save failed', error instanceof Error ? error.message : 'unknown');
      setSaveFailed(true);
      return;
    }
    setSaveMs(Math.round(performance.now() - started));
    setName('');
    setVillage('');
    setMembers('');
    setPosition(null);
  }

  const pending = rows.filter((r) => r.state === 'pending' || r.state === 'syncing').length;

  return (
    <SafeAreaView className="flex-1 bg-brand-50">
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerClassName="gap-3 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pt-4">
            {/* Banner: title, sign-out and today's count on one light-blue card with a gold accent. */}
            <View className="gap-3 overflow-hidden rounded-3xl bg-brand-200 p-4">
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                className="absolute -top-10 -right-10 h-32 w-32 rounded-full bg-white/40"
              />
              <View className="flex-row items-center justify-between">
                <View className="flex-1 gap-1">
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    className="h-1 w-10 rounded-full bg-gold-400"
                  />
                  <Text
                    testID="chw-households-title"
                    accessibilityRole="header"
                    className="text-2xl font-extrabold text-brand-950"
                  >
                    {t('chw.households.title')}
                  </Text>
                </View>
                <Pressable
                  testID="chw-sign-out"
                  accessibilityRole="button"
                  onPress={requestSignOut}
                  className="min-h-12 justify-center rounded-full bg-white/70 px-4"
                >
                  <Text className="font-medium text-brand-800">{t('chw.households.signOut')}</Text>
                </Pressable>
              </View>
              {/* Right under the sign-out button, so the CHW sees why sign-out did nothing without scrolling. */}
              {signOutBlocked && queued > 0 ? (
                <Text className="rounded-lg bg-red-50 p-3 text-red-900">
                  {t('chw.households.pendingSignOut', { count: queued })}
                </Text>
              ) : null}
              <Text className="rounded-2xl bg-white p-3 text-lg font-bold text-brand-950">
                {t('chw.visit.today', { count: today[0]?.n ?? 0 })}
              </Text>
            </View>
            <Pressable
              testID="chw-sync-now"
              accessibilityRole="button"
              onPress={onSyncNow}
              className="min-h-14 items-center justify-center rounded-2xl bg-brand-600 px-5 active:opacity-80"
            >
              <Text className="text-lg font-semibold text-white">{t('sync.syncNow')}</Text>
            </Pressable>
            <View className="flex-row gap-3">
              <Pressable
                testID="chw-enrol-open"
                accessibilityRole="button"
                onPress={onEnrol}
                className="min-h-20 flex-1 justify-center rounded-2xl border-l-4 border-gold-400 bg-white px-4 active:opacity-80"
              >
                <Text className="text-base font-semibold text-ink-900">{t('chw.enrol.open')}</Text>
              </Pressable>
              <Pressable
                testID="chw-health-open"
                accessibilityRole="button"
                onPress={onHealthInfo}
                className="min-h-20 flex-1 justify-center rounded-2xl border-l-4 border-brand-400 bg-white px-4 active:opacity-80"
              >
                <Text className="text-base font-semibold text-ink-900">{t('chw.health.open')}</Text>
              </Pressable>
            </View>
            <Text testID="chw-connection-status" className="text-ink-600">
              {status.connected ? t('sync.online') : t('sync.offline')}
            </Text>
            {syncFailing && offlineOnly ? (
              <Text className="rounded-lg bg-white p-3 text-ink-900">
                {t('sync.offlineNotice')}
              </Text>
            ) : syncFailing ? (
              <Text className="rounded-lg bg-red-50 p-3 text-red-900">{t('sync.failing')}</Text>
            ) : null}
            <Text testID="chw-last-sync" className="text-ink-600">
              {t('sync.lastSync', {
                time: status.lastSyncedAt ? status.lastSyncedAt.toLocaleString() : t('sync.never'),
              })}
            </Text>
            {pending > 0 ? (
              <Text
                testID="chw-sync-pending-notice"
                className="rounded-lg bg-amber-50 p-3 text-amber-900"
              >
                {t('sync.pendingNotice', { count: pending })}
              </Text>
            ) : null}

            <View className="gap-2 rounded-2xl border border-ink-200 bg-white p-3">
              <Text className="font-semibold text-ink-900">{t('chw.households.add')}</Text>
              {noCatchment ? (
                <Text className="rounded-lg bg-amber-50 p-3 text-amber-900">
                  {status.hasSynced
                    ? t('chw.households.noCatchment')
                    : t('chw.households.catchmentNotSynced')}
                </Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {catchments.map((c) => (
                    <Pressable
                      key={c.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: c.id === catchmentId }}
                      onPress={() => setCatchmentId(c.id)}
                      className={`min-h-12 justify-center rounded-full px-4 ${c.id === catchmentId ? 'bg-brand-600' : 'bg-ink-100'}`}
                    >
                      <Text className={c.id === catchmentId ? 'text-white' : 'text-ink-900'}>
                        {c.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <TextInput
                testID="chw-household-name"
                accessibilityLabel={t('chw.households.name')}
                placeholder={t('chw.households.name')}
                value={name}
                onChangeText={setName}
                className="min-h-12 rounded-lg border border-ink-200 px-3"
              />
              <TextInput
                testID="chw-household-village"
                accessibilityLabel={t('chw.households.village')}
                placeholder={t('chw.households.village')}
                value={village}
                onChangeText={setVillage}
                className="min-h-12 rounded-lg border border-ink-200 px-3"
              />
              <TextInput
                testID="chw-household-members"
                accessibilityLabel={t('chw.households.memberCount')}
                placeholder={t('chw.households.memberCount')}
                keyboardType="number-pad"
                value={members}
                onChangeText={setMembers}
                className="min-h-12 rounded-lg border border-ink-200 px-3"
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => void captureGps()}
                className="min-h-12 justify-center"
              >
                <Text className="text-brand-700">
                  {position
                    ? t('chw.households.gpsCaptured')
                    : gpsFailed
                      ? t('chw.households.gpsUnavailable')
                      : t('chw.households.captureGps')}
                </Text>
              </Pressable>
              {invalid ? <Text className="text-red-700">{t('chw.households.invalid')}</Text> : null}
              {saveFailed ? (
                <Text className="text-red-700">{t('chw.households.saveFailed')}</Text>
              ) : null}
              <Pressable
                testID="chw-household-save"
                accessibilityRole="button"
                accessibilityState={{ disabled: noCatchment }}
                disabled={noCatchment}
                onPress={() => void save()}
                className={`min-h-12 items-center justify-center rounded-xl ${noCatchment ? 'bg-ink-300' : 'bg-brand-600 active:bg-brand-700'}`}
              >
                <Text className="font-semibold text-white">{t('chw.households.save')}</Text>
              </Pressable>
            </View>

            <View className="rounded-2xl bg-white p-3">
              <Text className="font-semibold text-ink-900">{t('chw.metrics.title')}</Text>
              {saveMs !== null ? (
                <Text className="text-ink-700">{t('chw.metrics.localSave', { ms: saveMs })}</Text>
              ) : null}
              <Text className="text-ink-700">
                {coldStartMs === null
                  ? t('chw.metrics.coldStartNotMeasured')
                  : t('chw.metrics.coldStart', { ms: coldStartMs })}
              </Text>
              <Text className="text-ink-700">
                {t('chw.metrics.encryption', { version: getCipherVersion() ?? '?' })}
              </Text>
            </View>
            <KeptVisits reference={parseReference(referenceRow[0]?.json)} />
            {recentVisits.length > 0 ? (
              <View className="gap-2">
                <Text accessibilityRole="header" className="text-xl font-semibold text-ink-900">
                  {t('chw.visit.recent')}
                </Text>
                {recentVisits.map((v) => {
                  const danger = v.danger_signs !== null && v.danger_signs !== '[]';
                  const review = reviewOf.get(v.id);
                  const remedyKey = v.reason_code ? `sync.remedy.${v.reason_code}` : null;
                  return (
                    <View
                      key={v.id}
                      className={`gap-1 rounded-xl border p-3 ${danger && v.state === 'rejected' ? 'border-red-500 bg-red-50' : 'border-ink-200 bg-white'}`}
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-2">
                        <Text className="text-base font-semibold text-ink-900">
                          {v.household_name ?? '—'}
                        </Text>
                        <Text
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${STATE_STYLE[v.state]}`}
                        >
                          {v.state === 'pending'
                            ? t('sync.label.savedLocally')
                            : t(`sync.state.${v.state}`)}
                        </Text>
                      </View>
                      <Text className="text-ink-600">
                        {new Date(v.created_at).toLocaleString()}
                      </Text>
                      {danger ? (
                        <Text className="font-semibold text-red-800">
                          {t('chw.visit.dangerFound')}
                        </Text>
                      ) : null}
                      {remedyKey ? (
                        <Text className="text-red-800">
                          {i18n.exists(remedyKey)
                            ? t(remedyKey as never)
                            : t('sync.reason.UNKNOWN')}
                        </Text>
                      ) : null}
                      {review && v.state === 'synced' ? (
                        <Text className="text-ink-700">{t(`chw.visit.review.${review}`)}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
            {rows.length === 0 ? (
              <Text className="text-ink-600">{t('chw.households.empty')}</Text>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const state = item.state ?? 'synced';
          const reason: ReasonCode | 'UNKNOWN' | null =
            item.reason_code === null
              ? null
              : (KNOWN_REASON_CODES as readonly string[]).includes(item.reason_code)
                ? (item.reason_code as ReasonCode)
                : 'UNKNOWN';
          return (
            <View
              testID="chw-household-row"
              collapsable={false}
              className="gap-1 rounded-2xl border border-ink-200 bg-white p-3"
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-semibold text-ink-900">{item.name_or_head}</Text>
                <Text
                  testID={`chw-household-badge-${state}`}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${STATE_STYLE[state]}`}
                >
                  {t(`sync.state.${state}`)}
                </Text>
              </View>
              {item.village ? <Text className="text-ink-600">{item.village}</Text> : null}
              {item.member_count !== null ? (
                <Text className="text-ink-600">
                  {t('chw.households.memberCountValue', { count: item.member_count })}
                </Text>
              ) : null}
              {reason ? <Text className="text-red-800">{t(`sync.reason.${reason}`)}</Text> : null}
              {item.catchment_id ? (
                <Pressable
                  testID="chw-visit-open"
                  accessibilityRole="button"
                  onPress={() =>
                    onVisit({
                      id: item.id,
                      name: item.name_or_head,
                      catchment_id: item.catchment_id!,
                    })
                  }
                  className="mt-2 min-h-12 items-center justify-center rounded-xl bg-brand-600 px-5"
                >
                  <Text className="text-lg font-semibold text-white">{t('chw.visit.open')}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}
