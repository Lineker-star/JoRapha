import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Notices } from '@/components/credentialing/Notices';
import { AccessHistory } from '@/components/registration/AccessHistory';
import {
  AddContactForm,
  AdultRequestForm,
  AnswerRequestForms,
  ChildForm,
  ContactForm,
  CorrectionForm,
  EndAccessForm,
  EndContactForm,
  GiveConsentForm,
  RegisterForm,
  WithdrawConsentForm,
} from '@/components/registration/PatientForms';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { statusSchema } from '@/lib/assistant/rules';
import { getAuthState } from '@/lib/auth/session';
import { birthLabel } from '@/lib/registration/birth';
import { CARE_PURPOSE } from '@/lib/registration/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const linksSchema = z.object({
  as_caregiver: z.array(
    z.object({
      id: z.string(),
      patient_id: z.string().nullable(),
      kind: z.string().nullable(),
      status: z.string(),
      effective: z.boolean(),
      valid_to: z.string().nullable(),
      scopes: z.array(z.string()),
      name: z.string().nullable(),
    }),
  ),
  // Requests to an adult: only their date, whether or not they matched anyone.
  requests: z.array(z.object({ id: z.string(), requested_at: z.string() })),
  about_me: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['request', 'link']),
      kind: z.string().nullable(),
      scopes: z.array(z.string()),
      valid_to: z.string().nullable().optional(),
      caregiver: z.string(),
    }),
  ),
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function PatientAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const assistantT = await getTranslations('assistant');
  const contentT = await getTranslations('content');
  const t = await getTranslations('registration');
  const ts = await getTranslations('scheduling');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const date = (value: string | null | undefined) =>
    value ? format.dateTime(new Date(value), { dateStyle: 'medium' }) : '';
  const { userId } = await getAuthState();
  const supabase = await createSupabaseServerClient();

  // Never decide on partly loaded data: any read error stops the page.
  const policy = await supabase
    .schema('patient')
    .from('registration_policy')
    .select('registration_enabled, privacy_notice_version, synthetic')
    .maybeSingle();
  const person = await supabase
    .schema('identity')
    .from('person')
    .select(
      'id, family_name, given_names, birth_date, birth_date_precision, sex, phone, preferred_language, village_or_quarter, district, region',
    )
    .eq('user_account_id', userId ?? '')
    .maybeSingle();
  if (policy.error || person.error) throw new Error('could not read the record');
  const patient = person.data
    ? await supabase
        .schema('patient')
        .from('patient')
        .select('id, jorapha_id')
        .eq('person_id', person.data.id)
        .eq('status', 'active')
        .maybeSingle()
    : { data: null, error: null };
  if (patient.error) throw new Error('could not read the record');
  const version = policy.data?.privacy_notice_version ?? null;
  const synthetic = policy.data?.synthetic ? (
    <p className="rounded-lg bg-amber-50 px-4 py-3 text-amber-900">{t('synthetic')}</p>
  ) : null;

  if (!patient.data) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('register.title')}</h1>
        {synthetic}
        <p className="text-ink-600">{t('register.intro')}</p>
        <p className="text-ink-600">{t('register.notProof')}</p>
        {policy.data?.registration_enabled && version ? (
          <RegisterForm noticeVersion={version} />
        ) : (
          <p className="rounded-lg bg-brand-50 px-4 py-3 text-brand-900">{t('closed')}</p>
        )}
      </div>
    );
  }

  const me = patient.data;
  const now = new Date().toISOString();
  const p = person.data!;
  // Off by default; the link appears only when the assistant may answer.
  const assistant = statusSchema.safeParse(
    (await supabase.schema('api').rpc('assistant_status')).data,
  );
  const [consent, contacts, correction, links] = await Promise.all([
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
    supabase
      .schema('patient')
      .from('emergency_contact')
      .select('id, name, phone, relationship')
      .eq('patient_id', me.id)
      .eq('status', 'active')
      .order('created_at'),
    supabase
      .schema('patient')
      .from('identity_correction')
      .select('status')
      .eq('patient_id', me.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.schema('api').rpc('my_care_links'),
  ]);
  if (consent.error || contacts.error || correction.error || links.error) {
    throw new Error('could not read the record');
  }
  const parsedLinks = linksSchema.safeParse(links.data);
  if (!parsedLinks.success) throw new Error('could not read the record');
  const born = birthLabel(p.birth_date, p.birth_date_precision, (d, o) => format.dateTime(d, o));
  const scopes = (list: string[]) =>
    list.map((s) => t(`scope.${s}` as 'scope.view_record')).join(', ');

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-8 sm:py-10">
      <Notices />
      <div className="flex items-center gap-4 rounded-3xl bg-gradient-to-r from-brand-600 via-brand-600 to-brand-400 p-6 text-white shadow-lift">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
          <Icon name="user" className="h-7 w-7" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/patient/book" className={buttonClass('accent')}>
          <Icon name="calendar" />
          {ts('book.title')}
        </Link>
        <Link href="/patient/appointments" className={buttonClass('secondary')}>
          {ts('appointments.title')}
        </Link>
        <Link href="/patient/health" className={`${buttonClass('secondary')} sm:col-span-2`}>
          <Icon name="heart" />
          {tc('health.title')}
        </Link>
        <Link href="/patient/content" className={`${buttonClass('secondary')} sm:col-span-2`}>
          <Icon name="globe" />
          {contentT('packs.title')}
        </Link>
        {assistant.success && assistant.data.available ? (
          <Link href="/patient/assistant" className={`${buttonClass('secondary')} sm:col-span-2`}>
            <Icon name="message" />
            {assistantT('title')}
          </Link>
        ) : null}
      </div>
      {synthetic}

      <Section title={t('profile.details')}>
        <p className="text-lg font-medium">
          {p.given_names} {p.family_name}
        </p>
        <p>{t(born.key, born.values)}</p>
        <p className="font-mono text-lg" data-testid="jorapha-id" data-patient-id={me.id}>
          {t('profile.joraphaId', { id: me.jorapha_id ?? '' })}
        </p>
        <p className="text-ink-600">{t('profile.joraphaIdHint')}</p>
        {correction.data?.status === 'pending' ? (
          <p className="rounded-lg bg-brand-50 px-4 py-3">{t('profile.correctionPending')}</p>
        ) : (
          <>
            {correction.data ? (
              <p>
                {t('profile.correctionDone', {
                  status: t(
                    `profile.correctionStatus.${correction.data.status as 'applied' | 'rejected'}`,
                  ),
                })}
              </p>
            ) : null}
            <details>
              <summary className="cursor-pointer font-medium text-brand-700">
                {t('profile.correction')}
              </summary>
              <div className="mt-4">
                <CorrectionForm patientId={me.id} />
              </div>
            </details>
          </>
        )}
      </Section>

      <Section title={t('profile.contact')}>
        <ContactForm
          patientId={me.id}
          phone={p.phone}
          language={p.preferred_language}
          village={p.village_or_quarter}
          district={p.district}
          region={p.region}
        />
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

      <Section title={t('contacts.title')}>
        <p className="text-ink-600">{t('contacts.hint')}</p>
        {contacts.data.length === 0 ? <p>{t('contacts.none')}</p> : null}
        <ul className="space-y-3">
          {contacts.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {`${c.name} · ${c.phone}`}
                {c.relationship ? ` · ${c.relationship}` : ''}
              </span>
              <EndContactForm contactId={c.id} />
            </li>
          ))}
        </ul>
        <AddContactForm patientId={me.id} />
      </Section>

      <Section title={t('access.title')}>
        {parsedLinks.data.about_me.length === 0 ? <p>{t('access.none')}</p> : null}
        <ul className="space-y-6">
          {parsedLinks.data.about_me.map((l) => (
            <li key={l.id} className="space-y-3">
              {l.type === 'request' ? (
                <>
                  <p>{t('access.requested', { name: l.caregiver, scopes: scopes(l.scopes) })}</p>
                  <AnswerRequestForms requestId={l.id} />
                </>
              ) : (
                <>
                  <p>
                    {t('access.granted', {
                      name: l.caregiver,
                      scopes: scopes(l.scopes),
                      date: date(l.valid_to),
                    })}
                  </p>
                  {l.kind === 'adult_approval' ? <EndAccessForm linkId={l.id} /> : null}
                </>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('caregiver.title')}>
        {parsedLinks.data.as_caregiver.length + parsedLinks.data.requests.length === 0 ? (
          <p>{t('caregiver.none')}</p>
        ) : null}
        <ul className="space-y-3">
          {parsedLinks.data.as_caregiver.map((l) => (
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
              {l.patient_id && l.effective ? (
                <Link
                  href={`/patient/records/${l.patient_id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {t('caregiver.open')}
                </Link>
              ) : null}
            </li>
          ))}
          {parsedLinks.data.requests.map((r) => (
            <li key={r.id}>{t('caregiver.pendingAdult', { date: date(r.requested_at) })}</li>
          ))}
        </ul>
        {version && policy.data?.registration_enabled ? (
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
      <AccessHistory />
    </div>
  );
}
