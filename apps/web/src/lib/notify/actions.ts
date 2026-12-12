'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface NotifyState {
  error?: 'consent' | 'invalid' | 'tryAgain';
  done?: boolean;
}

/** The SMS consent text version shown on the page (FOR LEGAL REVIEW with the privacy notice). */
export const SMS_CONSENT_VERSION = 'sms-notice-draft-1';

const time = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]);

export async function savePreferences(_prev: NotifyState, form: FormData): Promise<NotifyState> {
  const p = z
    .object({
      push: z.string().optional(),
      sms: z.string().optional(),
      email: z.string().optional(),
      smsConsent: z.string().optional(),
      quietStart: time,
      quietEnd: time,
      locale: z.enum(['fr', 'en']),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success || (p.data.quietStart === '') !== (p.data.quietEnd === ''))
    return { error: 'invalid' };
  const sms = p.data.sms === 'on';
  if (sms && p.data.smsConsent !== 'on') return { error: 'consent' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('set_notification_preferences', {
    p_push: p.data.push === 'on',
    p_sms: sms,
    p_email: p.data.email === 'on',
    p_quiet_start: p.data.quietStart || null,
    p_quiet_end: p.data.quietEnd || null,
    p_locale: p.data.locale,
    p_sms_consent_version: sms ? SMS_CONSENT_VERSION : null,
  });
  if (error) return { error: error.message === 'SMS_CONSENT_REQUIRED' ? 'consent' : 'tryAgain' };
  revalidatePath('/[locale]/account/notifications', 'page');
  return { done: true };
}
