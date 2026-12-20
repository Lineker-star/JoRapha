import { type ContentPackList, parseContentPacks } from '@jorapha/domain';

/*
 * Health information in the phone app (Step 5.5, OFF-009): the packs approved by clinicians, read from the server and
 * kept encrypted on this phone for when there is no connection. The rules (in @jorapha/domain, shared with the CHW app):
 * nothing past its expiry, nothing from a list older than MAX_OFFLINE_DAYS or dated in the future, and a pack the server
 * withdrew is gone at the next successful check (the whole saved list is replaced).
 */

export type HealthInfo = ContentPackList;
export { type ShownPack, shownPacks, tooOldToShow } from '@jorapha/domain';

export const healthInfoCopyId = (userId: string) => `${userId}#health-info`;

/** The server's answer, or a saved copy: null when it is not a valid list (then nothing is shown from it). */
export const parseHealthInfo = (data: unknown): HealthInfo | null => parseContentPacks(data);
