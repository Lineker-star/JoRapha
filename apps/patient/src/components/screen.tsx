import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { onNoticeReceived } from '../lib/push';
import { withLimit } from '../lib/withLimit';
import { BRAND, Icon, type IconName } from './Icon';

/** Ends every screen, also when there is no approved emergency notice yet. */
export function EmergencyLine() {
  const { t } = useTranslation();
  return (
    <View className="flex-row gap-2 pt-2">
      <Icon name="alert" size={18} color="#c2410c" />
      <Text className="flex-1 text-sm font-medium text-orange-700">{t('app.emergency')}</Text>
    </View>
  );
}

/** One tab: a large title, pull to refresh, and a readable width on tablets. The emergency line ends every one. */
export function TabScreen({
  title,
  intro,
  refreshing = false,
  onRefresh,
  children,
}: {
  title: string;
  intro?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-brand-50">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="w-full max-w-2xl gap-5 self-center px-5 pb-10 pt-4"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BRAND} />
          ) : undefined
        }
      >
        <View className="gap-1">
          <Text accessibilityRole="header" className="text-3xl font-bold text-brand-900">
            {title}
          </Text>
          {intro ? <Text className="text-base text-ink-600">{intro}</Text> : null}
        </View>
        {children}
        <EmergencyLine />
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <View
      style={{ elevation: 2 }}
      className="gap-2 rounded-3xl border border-brand-100 bg-white p-5"
    >
      {children}
    </View>
  );
}

/** A row that opens something, as in the phone's own settings. */
export function LinkRow({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: '#e0f2fe' }}
      className="min-h-12 flex-row items-center gap-3 rounded-2xl bg-white px-4 py-3 active:bg-brand-50"
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-brand-100">
        <Icon name={icon} size={22} color={BRAND} />
      </View>
      <Text className="flex-1 text-base font-medium text-ink-900">{label}</Text>
      <Icon name="chevronRight" size={20} color="#94a3b8" />
    </Pressable>
  );
}

/** After this, "could not be loaded" is more honest than an old answer. */
const READ_LIMIT = 20_000;

export interface Loaded<T> {
  data: T | null;
  /** When the server gave this answer. */
  at: number | null;
  /** The last read failed: what is on screen, if anything, may be out of date. */
  failed: boolean;
  loading: boolean;
  reload: () => void;
}

/** The time now, moving on while the app stays open: a visit must not stay "next" after it is over. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 30_000);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  return now;
}

/**
 * Reads from the server when the tab opens, on request, when the person comes back to the app and when a notice
 * arrives: an app left open must not keep showing a visit that was cancelled meanwhile. An answer that comes too late is ignored.
 */
export function useLoaded<T>(read: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Omit<Loaded<T>, 'reload'>>({
    data: null,
    at: null,
    failed: false,
    loading: true,
  });
  const attempt = useRef(0);
  const run = useCallback(() => {
    const current = ++attempt.current;
    withLimit(read(), READ_LIMIT).then(
      (data) => {
        if (current === attempt.current)
          setState({ data, at: Date.now(), failed: false, loading: false });
      },
      () => {
        // The old answer is dropped: an old time must not stay under "could not be loaded".
        if (current === attempt.current)
          setState({ data: null, at: null, failed: true, loading: false });
      },
    );
  }, [read]);
  useEffect(() => {
    const counter = attempt;
    run();
    return () => {
      counter.current++;
    };
  }, [run]);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    run();
  }, [run]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      // Shows that it is reading again: what is on screen is from before.
      if (next === 'active') reload();
    });
    const stop = onNoticeReceived(reload);
    return () => {
      subscription.remove();
      stop();
    };
  }, [reload]);
  return { ...state, reload };
}
