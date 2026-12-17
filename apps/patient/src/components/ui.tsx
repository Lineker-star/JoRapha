import type { ReactNode } from 'react';
import { Pressable, Text, TextInput, type TextInputProps, View } from 'react-native';

import { DEEP, Icon, type IconName } from './Icon';

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor="#475569"
      {...input}
      className="min-h-14 rounded-2xl border border-ink-200 bg-white px-4 text-base text-ink-900 focus:border-brand-600"
    />
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: IconName;
  /** When the words on the button are not enough on their own, as in a list. */
  accessibilityLabel?: string;
}

function Button({
  label,
  onPress,
  disabled,
  icon,
  accessibilityLabel,
  look,
}: ButtonProps & { look: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-14 items-center justify-center rounded-2xl px-5 py-2 active:opacity-80 disabled:opacity-60 ${look}`}
    >
      <View className="flex-row items-center gap-2">
        {icon ? <Icon name={icon} size={20} color={DEEP} /> : null}
        <Text className="shrink text-center text-base font-bold text-brand-950">{label}</Text>
      </View>
    </Pressable>
  );
}

/** Dark text on light blue, as on the website. */
export function PrimaryButton(props: ButtonProps) {
  return <Button {...props} look="bg-brand-400" />;
}

export function SecondaryButton(props: ButtonProps) {
  return <Button {...props} look="border border-brand-200 bg-white" />;
}

export function Message({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <Text
      accessibilityLiveRegion="polite"
      className={
        tone === 'error'
          ? 'overflow-hidden rounded-2xl bg-red-50 p-4 text-red-900'
          : 'overflow-hidden rounded-2xl bg-brand-100 p-4 text-brand-900'
      }
    >
      {children}
    </Text>
  );
}
