'use server';

import { CONTENT_LOCALES } from '@jorapha/domain';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type ContentError, contentErrorKey } from './rules';

/*
 * Health content (Step 5.5, migration 0041), with the caller's own session: the database decides who may add
 * (platform admin), approve (a clinician who did not add it) and publish.
 */
export interface ContentState {
  error?: ContentError;
  done?: boolean;
}

const id = z.guid();
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,59}$/);

async function call(fn: string, args: Record<string, unknown>): Promise<ContentState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: contentErrorKey(error.message) };
  revalidatePath('/[locale]/admin/content', 'page');
  revalidatePath('/[locale]/clinician/content', 'page');
  return { done: true };
}

export async function addAsset(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      assetId: id,
      code,
      kind: z.enum(['text', 'audio', 'video']),
      locale: z.enum(CONTENT_LOCALES),
      title: z.string().trim().min(2).max(200),
      body: z.string().trim().max(8000),
      path: z.string().max(60).optional(),
      seconds: z.coerce.number().int().min(1).max(3600).optional(),
      sha256: z.string().length(64).optional(),
    })
    .safeParse(Object.fromEntries([...form].filter(([, v]) => typeof v === 'string')));
  if (!p.success || (p.data.kind === 'text' && p.data.body.length < 2)) return { error: 'invalid' };
  return call('add_content_asset', {
    p_id: p.data.assetId,
    p_code: p.data.code,
    p_kind: p.data.kind,
    p_locale: p.data.locale,
    p_title: p.data.title,
    p_body: p.data.body || null,
    p_storage_path: p.data.path ?? null,
    p_duration_seconds: p.data.seconds ?? null,
    p_sha256: p.data.sha256 ?? null,
  });
}

export async function approveAsset(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      assetId: id,
      reference: z.string().trim().min(3).max(300),
      expires: z.iso.date(),
      confirmed: z.literal('yes'),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return call('approve_content_asset', {
    p_asset_id: p.data.assetId,
    p_reference: p.data.reference,
    p_expires_on: p.data.expires,
    p_confirmed: true,
  });
}

export async function retireAsset(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({ assetId: id, reason: z.string().trim().min(5).max(200) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return call('retire_content_asset', { p_asset_id: p.data.assetId, p_reason: p.data.reason });
}

export async function publishPack(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      code,
      locale: z.enum(CONTENT_LOCALES),
      assets: z.array(id).min(1).max(200),
    })
    .safeParse({ ...Object.fromEntries(form), assets: form.getAll('assets') });
  if (!p.success) return { error: 'invalid' };
  return call('publish_content_pack', {
    p_code: p.data.code,
    p_locale: p.data.locale,
    p_asset_ids: p.data.assets,
  });
}

export async function retirePack(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({ packId: id, reason: z.string().trim().min(5).max(200) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return call('retire_content_pack', { p_pack_id: p.data.packId, p_reason: p.data.reason });
}
