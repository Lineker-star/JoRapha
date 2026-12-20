import { getFormatter, getTranslations } from 'next-intl/server';

import { AccessHistory } from '@/components/registration/AccessHistory';
import {
  AdultRequestForm,
  AnswerRequestForms,
  ChildForm,
  EndAccessForm,
  GiveConsentForm,
  WithdrawConsentForm,
} from '@/components/registration/PatientForms';
import { SyntheticNotice } from '@/components/registration/SyntheticNotice';
import { PageHeader } from '@/components/ui/Card';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { loadCareLinks, loadMe } from '@/lib/registration/load';
import { CARE_PURPOSE } from '@/lib/registration/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Who may see my record, the people I care for, and who used my record. */
export default async function FamilyPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const tp = await getTranslations('familyPage');
  const t = await getTranslations('registration');
  const format = await getFormatter();
  const date = (value: string | null | undefined) =>
    value ? format.dateTime(new Date(value), { dateStyle: 'medium' }) : '';
  const { me, version, open, synthetic } = await loadMe();
  if (!me) return redirect({ href: '/patient', locale });
  const now = new Date().toISOString();
  const supabase = await createSupabaseServerClient();
  const [consent, links] = await Promise.all([
    supabase
      .schema('patient')
      .from('consent')
      .select('id, period_start')
      .eq('patient_id', me.id)
      .eq('purpose', CARE_PURPOSE)
      .eq('status', 'active')
      .is('recipient_organization_id', null)
      .is('recipient_practitioner_role_id', null)
      .lte('period_start', now)
      .or(`period_end.is.null,period_end.gt.${now}`)
      .order('period_start', { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadCareLinks(),
  ]);
  if (consent.error) throw new Error('could not read the record');
  const scopes = (list: string[]) =>
    list.map((s) => t(`scope.${s}` as 'scope.view_record')).join(', ');

  return (
    <>
      <PageHeader
        image="/images/photos/consultation.webp"
        title={tp('title')}
        intro={tp('intro')}
        icon="users"
      />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        {synthetic ? <SyntheticNotice /> : null}
        <Section title={t('access.title')}>
          {links.about_me.length === 0 ? <p>{t('access.none')}</p> : null}
          <ul className="space-y-6">
            {links.about_me.map((l) => (
              <li key={l.id} className="space-y-3">
                {l.type === 'request' ? (
                  <>
                    <p>{t('access.requested', { name: l.caregiver, scopes: scopes(l.scopes) })}</p>
                    <AnswerRequestForms requestId={l.id} />
                  </>
                ) : (
                  <>
                    <p>
                      {l.valid_to
                        ? t('access.granted', {
                            name: l.caregiver,
                            scopes: scopes(l.scopes),
                            date: date(l.valid_to),
                          })
                        : t('access.grantedOpen', { name: l.caregiver, scopes: scopes(l.scopes) })}
                    </p>
                    {l.kind === 'adult_approval' ? <EndAccessForm linkId={l.id} /> : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t('caregiver.title')}>
          {links.as_caregiver.length + links.requests.length === 0 ? (
            <p>{t('caregiver.none')}</p>
          ) : null}
          <ul className="space-y-3">
            {links.as_caregiver.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {l.status === 'pending'
                    ? t('caregiver.pendingChild', { name: l.name ?? '' })
                    : l.status === 'verified' && l.effective
                      ? t('caregiver.active', {
                          name: l.name ?? '',
                          scopes: scopes(l.scopes),
                          date: date(l.valid_to),
                        })
                      : l.status === 'verified'
                        ? t('caregiver.blocked', { name: l.name ?? '' })
                        : t('caregiver.ended')}
                </span>
                {l.patient_id && l.effective && l.can_view_record ? (
                  <Link
                    href={`/patient/records/${l.patient_id}`}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {t('caregiver.open')}
                  </Link>
                ) : null}
              </li>
            ))}
            {links.requests.map((r) => (
              <li key={r.id}>{t('caregiver.pendingAdult', { date: date(r.requested_at) })}</li>
            ))}
          </ul>
          {version && open ? (
            <details>
              <summary className="cursor-pointer font-medium text-brand-700">
                {t('caregiver.addChild')}
              </summary>
              <div className="mt-4">
                <ChildForm noticeVersion={version} />
              </div>
            </details>
          ) : null}
          <details>
            <summary className="cursor-pointer font-medium text-brand-700">
              {t('caregiver.askAdult')}
            </summary>
            <div className="mt-4">
              <AdultRequestForm />
            </div>
          </details>
        </Section>

        <Section title={t('consent.title')}>
          <p className="text-sm text-ink-600">{t('consent.legalReview')}</p>
          <p>{t('consent.explain')}</p>
          {consent.data ? (
            <>
              <p className="font-medium">
                {t('consent.on', { date: date(consent.data.period_start) })}
              </p>
              <WithdrawConsentForm consentId={consent.data.id} />
            </>
          ) : (
            <>
              <p className="font-medium">{t('consent.off')}</p>
              {version ? <GiveConsentForm patientId={me.id} noticeVersion={version} /> : null}
            </>
          )}
        </Section>

        <AccessHistory />
      </div>
    </>
  );
}
