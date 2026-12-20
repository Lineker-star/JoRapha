import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

/** The CHW app's own icon and name, at the top of the sign-in and lock screens. Decorative for screen readers. */
export function BrandMark() {
  const { t } = useTranslation();
  return (
    <View
      className="items-center gap-3"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={require('../../assets/images/icon.png')}
        style={{ width: 72, height: 72, borderRadius: 20 }}
        contentFit="cover"
      />
      <Text className="text-lg font-bold text-brand-900">{t('common.appName')}</Text>
      <View className="h-1 w-10 rounded-full bg-gold-400" />
    </View>
  );
}
