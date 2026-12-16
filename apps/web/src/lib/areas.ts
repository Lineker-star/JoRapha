/** The four web areas (route groups). */
export const areas = [
  { id: 'patient' },
  { id: 'clinician' },
  { id: 'facility' },
  { id: 'admin' },
] as const;

export type AreaId = (typeof areas)[number]['id'];

export function areaHref(id: AreaId): `/${AreaId}` {
  return `/${id}`;
}
