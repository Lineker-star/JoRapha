import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEEP, Icon, type IconName } from './Icon';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  /** A number on the icon. null: it could not be read, which must not look like "nothing new". */
  badge?: number | null;
  badgeLabel?: string;
}

/** The bar at the bottom of the app, above the phone's own gesture area. */
export function TabBar<T extends string>({
  items,
  active,
  onChange,
  disabled = false,
}: {
  items: TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  /** While an answer is awaited that must be seen. */
  disabled?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{ paddingBottom: Math.max(insets.bottom, 6), elevation: 12 }}
      className="flex-row justify-center rounded-t-3xl border-t border-brand-100 bg-white pt-2"
    >
      {items.map((item) => {
        const on = item.id === active;
        const shown = item.badge === null ? '?' : (item.badge ?? 0) > 9 ? '9+' : item.badge || null;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled }}
            disabled={disabled}
            accessibilityLabel={item.badgeLabel ?? item.label}
            onPress={() => onChange(item.id)}
            android_ripple={{ color: '#bae6fd', borderless: true }}
            className="min-h-12 max-w-[160px] flex-1 items-center justify-center gap-0.5"
          >
            <View
              className={`h-8 w-14 items-center justify-center rounded-full ${on ? 'bg-brand-200' : ''}`}
            >
              <Icon name={item.icon} color={on ? DEEP : '#475569'} />
              {shown ? (
                <View className="absolute -top-0.5 right-1.5 h-4 min-w-4 items-center justify-center rounded-full bg-brand-700 px-1">
                  <Text className="text-[10px] font-bold text-white">{shown}</Text>
                </View>
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              className={`text-[11px] font-bold ${on ? 'text-brand-800' : 'text-ink-600'}`}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
