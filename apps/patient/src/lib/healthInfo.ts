import {
  type ContentItem,
  type ContentPack,
  contentPacksSchema,
  MAX_OFFLINE_DAYS,
  usableItems,
} from '@jorapha/domain';

/*
 * Health information in the phone app (Step 5.5, OFF-009): the packs approved by clinicians, read from the server and
 * kept encrypted on this phone for when there is no connection. The same rules as the website: nothing past its expiry,
 * nothing from a list older than MAX_OFFLINE_DAYS or dated in the future, and a pack the server withdrew is gone at the
 * next successful check (the whole saved list is replaced). Recordings are listened to on the website for now.
 */

export interface HealthInfo {
  checked_at: string;
  packs: ContentPack[];
}

export const healthInfoCopyId = (userId: string) => `${userId}#health-info`;

/** The server's answer, or a saved copy: null when it is not a valid list (then nothing is shown from it). */
export function parseHealthInfo(data: unknown): HealthInfo | null {
  const parsed = contentPacksSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export interface ShownPack {
  pack: ContentPack;
  items: ContentItem[];
}

/** The packs with something that may be shown now; the app's language first, then the others in the server's order. */
export function shownPacks(info: HealthInfo, now: number, language: string): ShownPack[] {
  const shown = info.packs
    .map((pack) => ({ pack, items: usableItems(pack, info.checked_at, now) }))
    .filter((p) => p.items.length > 0);
  return [
    ...shown.filter((p) => p.pack.locale === language),
    ...shown.filter((p) => p.pack.locale !== language),
  ];
}

/** A saved list that can no longer be shown because of its age (or a wrong clock): the person must connect again. */
export function tooOldToShow(info: HealthInfo, now: number): boolean {
  const age = now - Date.parse(info.checked_at);
  return !(age >= -5 * 60_000 && age <= MAX_OFFLINE_DAYS * 86_400_000);
}
