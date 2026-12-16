import type { IconName } from '../components/ui/Icon';

/** The four web areas (route groups) and the icon of their card on the landing page. */
export const areas = [
  { id: 'patient', icon: 'heart' },
  { id: 'clinician', icon: 'stethoscope' },
  { id: 'facility', icon: 'building' },
  { id: 'admin', icon: 'settings' },
] as const satisfies readonly { id: string; icon: IconName }[];

export type AreaId = (typeof areas)[number]['id'];

export function areaHref(id: AreaId): `/${AreaId}` {
  return `/${id}`;
}
