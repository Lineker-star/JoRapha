import type { IconName } from '../components/ui/Icon';

/** The four web areas (route groups) and the photo and icon of their card on the landing page. */
export const areas = [
  { id: 'patient', icon: 'heart', image: '/images/photos/video-patient.webp' },
  { id: 'clinician', icon: 'stethoscope', image: '/images/photos/stethoscope.webp' },
  { id: 'facility', icon: 'building', image: '/images/photos/team-video.webp' },
  { id: 'admin', icon: 'settings', image: '/images/photos/corridor.webp' },
] as const satisfies readonly { id: string; icon: IconName; image: string }[];

export type AreaId = (typeof areas)[number]['id'];

export function areaHref(id: AreaId): `/${AreaId}` {
  return `/${id}`;
}
