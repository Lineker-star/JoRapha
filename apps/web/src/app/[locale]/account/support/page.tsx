import { getMessages, getTranslations } from 'next-intl/server';

import { Field } from '@/components/auth/FormParts';
import { SelectField, TextArea } from '@/components/support/Fields';
import { RequestList } from '@/components/support/RequestList';
import { ActionForm } from '@/components/ui/ActionForm';
import { PageHeader } from '@/components/ui/Card';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { openRequest } from '@/lib/support/actions';
import { loadMyRequests } from '@/lib/support/load';
import { CATEGORIES } from '@/lib/support/rules';

/** Help and complaints (BR-009): write to the JoRapha team and follow the answers. */
export default async function SupportPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  if (!(await getAuthState()).signedIn)
    redirect({ href: '/sign-in?next=' + encodeURIComponent(`/${locale}/account/support`), locale });
  const t = await getTranslations('support');
  const errors = (await getMessages()).support.errors;
  const tApp = await getTranslations('app');
  const requests = await loadMyRequests();
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="message" />
      <div className="mx-auto max-w-3xl space-y-7 px-4 py-5">
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-medium text-amber-950">
          {tApp('emergency')}
        </p>
        <section aria-labelledby="mine">
          <SectionTitle id="mine" title={t('mine')} />
          {requests === null ? (
            <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
              {t('loadFailed')}
            </p>
          ) : requests.length === 0 ? (
            <p className="mt-2 text-ink-600">{t('none')}</p>
          ) : (
            <div className="mt-3">
              <RequestList requests={requests} base="/account/support" />
            </div>
          )}
        </section>
        <section aria-labelledby="new">
          <SectionTitle id="new" title={t('new.title')} />
          <ActionForm
            action={openRequest}
            errors={errors}
            idField="requestId"
            submitLabel={t('new.send')}
            doneMessage={t('new.sent')}
            className="mt-3 space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:p-6"
          >
            <SelectField
              name="category"
              label={t('new.category')}
              placeholder={t('new.choose')}
              options={CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))}
            />
            <Field
              name="subject"
              label={t('new.subject')}
              required
              minLength={3}
              maxLength={120}
              autoComplete="off"
            />
            <TextArea label={t('new.body')} hint={t('noHealth')} />
            <p className="text-sm text-ink-600">{t('new.complaint')}</p>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
