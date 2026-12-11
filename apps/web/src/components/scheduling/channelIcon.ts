import type { IconName } from '@/components/ui/Icon';
import type { Channel } from '@/lib/scheduling/rules';

/** Icon of each consultation channel (plain module: used by server and client components). */
export const CHANNEL_ICON: Record<Channel, IconName> = {
  in_person: 'building',
  video: 'video',
  audio: 'phone',
  chat: 'message',
};
