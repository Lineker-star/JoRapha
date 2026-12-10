'use server';

import { defaultLocale, isLocale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { ORG_ROLES, TEST_ROLES } from './rules';

/*
 * Test-environment tools (migration 0024). The database refuses them unless the caller is a platform administrator
 * with MFA AND the database is marked as a test environment; these actions only check the shape of the input.
 */

export type TestEnvError =
  'notTestEnvironment' | 'accountNotFound' | 'roleExists' | 'notAllowed' | 'tryAgain';

export interface TestEnvState {
  error?: TestEnvError;
  done?: boolean;
}

function errorOf(error: { code?: string; message?: string }): TestEnvError {
  switch (error.message) {
    case 'NOT_A_TEST_ENVIRONMENT':
      return 'notTestEnvironment';
    case 'ACCOUNT_NOT_FOUND':
      return 'accountNotFound';
    case 'ROLE_EXISTS':
      return 'roleExists';
    default:
      return error.code === '42501' ? 'notAllowed' : 'tryAgain';
  }
}

function localeOf(form: FormData): string {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

export async function setTestRegistration(_: TestEnvState, form: FormData): Promise<TestEnvState> {
  const open = z.enum(['yes', 'no']).safeParse(form.get('open'));
  if (!open.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .schema('api')
    .rpc('set_test_registration', { p_open: open.data === 'yes' });
  revalidatePath(`/${localeOf(form)}/admin/test`);
  return error ? { error: errorOf(error) } : { done: true };
}

export async function grantTestRole(_: TestEnvState, form: FormData): Promise<TestEnvState> {
  const parsed = z
    .object({
      email: z.email().max(254),
      role: z.enum(TEST_ROLES),
      organizationId: z.guid().optional(),
    })
    .safeParse({
      email: form.get('email'),
      role: form.get('role'),
      organizationId: form.get('organizationId') || undefined,
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const needsOrg = ORG_ROLES.includes(parsed.data.role);
  if (needsOrg !== Boolean(parsed.data.organizationId)) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('test_grant_role', {
    p_email: parsed.data.email,
    p_role: parsed.data.role,
    p_organization_id: needsOrg ? (parsed.data.organizationId ?? null) : null,
  });
  revalidatePath(`/${localeOf(form)}/admin/test`);
  return error ? { error: errorOf(error) } : { done: true };
}
