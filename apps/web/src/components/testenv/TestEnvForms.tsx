'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState } from 'react';

import { Field, FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/credentialing/buttonClass';
import { SelectField } from '@/components/credentialing/parts';
import { grantTestRole, setTestRegistration, type TestEnvState } from '@/lib/testenv/actions';
import { TEST_ROLES } from '@/lib/testenv/rules';

function TestForm({
  action,
  submitLabel,
  tone = 'primary',
  children,
}: {
  action: (prev: TestEnvState, form: FormData) => Promise<TestEnvState>;
  submitLabel: string;
  tone?: ButtonTone;
  children?: ReactNode;
}) {
  const t = useTranslations('testEnv');
  const locale = useLocale() as Locale;
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {children}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{t('saved')}</FormMessage> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}

export function RegistrationSwitch({ open }: { open: boolean }) {
  const t = useTranslations('testEnv');
  return (
    <TestForm
      action={setTestRegistration}
      submitLabel={open ? t('registration.close') : t('registration.open')}
      tone={open ? 'secondary' : 'primary'}
    >
      <input type="hidden" name="open" value={open ? 'no' : 'yes'} />
    </TestForm>
  );
}

export function GrantRoleForm({
  organizations,
}: {
  organizations: readonly { id: string; name: string }[];
}) {
  const t = useTranslations('testEnv');
  return (
    <TestForm action={grantTestRole} submitLabel={t('roles.grant')}>
      <Field label={t('roles.email')} name="email" type="email" required autoComplete="off" />
      <SelectField label={t('roles.role')} name="role" defaultValue="records_reviewer">
        {TEST_ROLES.map((role) => (
          <option key={role} value={role}>
            {t(`roles.names.${role}`)}
          </option>
        ))}
      </SelectField>
      <SelectField label={t('roles.organization')} name="organizationId" defaultValue="">
        <option value="">{t('roles.noOrganization')}</option>
        {organizations.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </SelectField>
      <p className="text-sm text-ink-600">{t('roles.organizationHint')}</p>
    </TestForm>
  );
}
