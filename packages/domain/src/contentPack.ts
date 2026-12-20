import { z } from 'zod';

/**
 * Offline content packs (Step 5.5, OFF-009; api.content_packs, migration 0041): clinically reviewed text and
 * low-bitrate audio or video in French, English, Fulfulde (ff) or Gbaya (gba). Nothing expired or damaged is shown.
 */
export const CONTENT_LOCALES = ['fr', 'en', 'ff', 'gba'] as const;
export type ContentLocale = (typeof CONTENT_LOCALES)[number];

export const contentItemSchema = z
  .object({
    id: z.guid(),
    code: z.string().min(1),
    kind: z.enum(['text', 'audio', 'video']),
    version: z.number().int().positive(),
    title: z.string().min(1),
    body: z.string().nullable(),
    path: z.string().nullable(),
    mime_type: z.string().nullable(),
    byte_size: z.number().int().positive().nullable(),
    duration_seconds: z.number().int().positive().nullable(),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    approved_on: z.string(),
    expires_at: z.string(),
  })
  .refine((i) => (i.kind === 'text' ? i.body !== null : i.path !== null && i.sha256 !== null));
export type ContentItem = z.infer<typeof contentItemSchema>;

export const contentPackSchema = z.object({
  id: z.guid(),
  code: z.string().min(1),
  locale: z.enum(CONTENT_LOCALES),
  version: z.number().int().positive(),
  published_at: z.string(),
  expires_at: z.string(),
  complete: z.boolean(),
  items: z.array(contentItemSchema),
});
export type ContentPack = z.infer<typeof contentPackSchema>;

export const contentPacksSchema = z.object({
  checked_at: z.string(),
  packs: z.array(contentPackSchema),
});

/** A saved list older than this is not shown until the phone has checked again: something may have been withdrawn. */
export const MAX_OFFLINE_DAYS = 30;

/** What may be shown from a pack at this moment, with or without a connection: nothing past its expiry, from an old list,
 *  or from a list dated in the future (wrong clock). */
export function usableItems(pack: ContentPack, checkedAt: string, now: number): ContentItem[] {
  const age = now - Date.parse(checkedAt);
  if (!(age >= -5 * 60_000 && age <= MAX_OFFLINE_DAYS * 86_400_000)) return [];
  if (!(Date.parse(pack.expires_at) > now)) return [];
  return pack.items.filter((i) => Date.parse(i.expires_at) > now);
}

/** Bytes to download for the pack (recordings only; texts are in the manifest). */
export function packBytes(pack: ContentPack): number {
  return pack.items.reduce((sum, i) => sum + (i.byte_size ?? 0), 0);
}

/** A copy already on the phone is replaced when the server offers another version of the same pack. */
export function needsUpdate(saved: ContentPack | null, offered: ContentPack): boolean {
  return saved === null || saved.id !== offered.id || saved.items.length !== offered.items.length;
}

/** The downloaded file is exactly the approved one. Anything else is thrown away, never played. */
export function matchesChecksum(item: ContentItem, sha256Hex: string): boolean {
  return item.sha256 !== null && item.sha256 === sha256Hex.toLowerCase();
}

/** After a successful check of the full list: saved packs the server no longer offers were withdrawn, so delete them. */
export function packsToDelete(saved: ContentPack[], offered: ContentPack[]): ContentPack[] {
  const live = new Set(offered.map((p) => `${p.code}:${p.locale}`));
  return saved.filter((p) => !live.has(`${p.code}:${p.locale}`));
}

export interface ContentPackList {
  checked_at: string;
  packs: ContentPack[];
}

/** The server's answer or a copy saved on a phone: null when it is not a valid list (then nothing is shown from it). */
export function parseContentPacks(data: unknown): ContentPackList | null {
  const parsed = contentPacksSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export interface ShownPack {
  pack: ContentPack;
  items: ContentItem[];
}

/** The packs with something that may be shown now; the app's language first, then the others in the server's order. */
export function shownPacks(info: ContentPackList, now: number, language: string): ShownPack[] {
  const shown = info.packs
    .map((pack) => ({ pack, items: usableItems(pack, info.checked_at, now) }))
    .filter((p) => p.items.length > 0);
  return [
    ...shown.filter((p) => p.pack.locale === language),
    ...shown.filter((p) => p.pack.locale !== language),
  ];
}

/** A saved list that can no longer be shown because of its age (or a wrong clock): the person must connect again. */
export function tooOldToShow(info: ContentPackList, now: number): boolean {
  const age = now - Date.parse(info.checked_at);
  return !(age >= -5 * 60_000 && age <= MAX_OFFLINE_DAYS * 86_400_000);
}
