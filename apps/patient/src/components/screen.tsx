import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BRAND, Icon, type IconName } from './Icon';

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
  const { t } = useTranslation();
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
        <View className="flex-row gap-2 pt-2">
          <Icon name="alert" size={18} color="#c2410c" />
          <Text className="flex-1 text-sm font-medium text-orange-700">{t('app.emergency')}</Text>
        </View>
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

export interface Loaded<T> {
  data: T | null;
  /** The last read failed: what is on screen, if anything, may be out of date. */
  failed: boolean;
  loading: boolean;
  reload: () => void;
}

/** Reads from the server when the tab opens and on request. An answer that comes too late is ignored. */
export function useLoaded<T>(read: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; failed: boolean; loading: boolean }>({
    data: null,
    failed: false,
    loading: true,
  });
  const attempt = useRef(0);
  const run = useCallback(() => {
    const current = ++attempt.current;
    read().then(
      (data) => {
        if (current === attempt.current) setState({ data, failed: false, loading: false });
      },
      () => {
        // The old answer is dropped: an old time must not stay under "could not be loaded".
        if (current === attempt.current) setState({ data: null, failed: true, loading: false });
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
  return { ...state, reload };
}
