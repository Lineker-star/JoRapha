'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

import type { ActionState } from '@/components/ui/ActionForm';

import { FILTER_COOKIE, FILTER_COOKIE_SECONDS } from './filters';
import { readFilters, readPatient } from './review';

/**
 * Keeps the filters of a review in a short-lived cookie rather than in the page address, so a JoRapha ID never reaches
 * request logs or browser history. A JoRapha ID that cannot be read is refused: the review never silently widens to
 * the whole platform. The database checks who may review (api.audit_review).
 */
export async function applyAuditFilters(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (readPatient(form.get('patient')) === false) return { error: 'patientFormat' };
  const filters = readFilters(Object.fromEntries(form));
  (await cookies()).set(FILTER_COOKIE, JSON.stringify(filters), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: FILTER_COOKIE_SECONDS,
  });
  revalidatePath('/[locale]/admin/audit', 'page');
  return { done: true, goTo: '/admin/audit' };
}

export async function clearAuditFilters(): Promise<ActionState> {
  (await cookies()).delete(FILTER_COOKIE);
  revalidatePath('/[locale]/admin/audit', 'page');
  return { done: true, goTo: '/admin/audit' };
}
