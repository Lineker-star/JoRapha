import { Image } from 'react-native';

/** Line icons shared with the web app, rendered by scripts/app-icons.mjs. Always decorative: the text says it. */
const ICONS = {
  alert: require('../../assets/icons/alert.png'),
  badgeCheck: require('../../assets/icons/badgeCheck.png'),
  bell: require('../../assets/icons/bell.png'),
  building: require('../../assets/icons/building.png'),
  calendar: require('../../assets/icons/calendar.png'),
  chevronRight: require('../../assets/icons/chevronRight.png'),
  clock: require('../../assets/icons/clock.png'),
  file: require('../../assets/icons/file.png'),
  flask: require('../../assets/icons/flask.png'),
  globe: require('../../assets/icons/globe.png'),
  grid: require('../../assets/icons/grid.png'),
  heart: require('../../assets/icons/heart.png'),
  home: require('../../assets/icons/home.png'),
  lock: require('../../assets/icons/lock.png'),
  mapPin: require('../../assets/icons/mapPin.png'),
  message: require('../../assets/icons/message.png'),
  phone: require('../../assets/icons/phone.png'),
  pill: require('../../assets/icons/pill.png'),
  plus: require('../../assets/icons/plus.png'),
  shield: require('../../assets/icons/shield.png'),
  stethoscope: require('../../assets/icons/stethoscope.png'),
  user: require('../../assets/icons/user.png'),
  video: require('../../assets/icons/video.png'),
} as const;
export type IconName = keyof typeof ICONS;

export const INK = '#0f172a';
export const BRAND = '#0369a1';
/** Text and icons on a light blue fill. */
export const DEEP = '#082f49';

export function Icon({
  name,
  size = 24,
  color = INK,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Image
      source={ICONS[name] as number}
      style={{ width: size, height: size, tintColor: color }}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
