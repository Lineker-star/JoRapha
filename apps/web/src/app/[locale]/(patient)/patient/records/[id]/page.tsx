import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { AccessHistory } from '@/components/registration/AccessHistory';
import { GiveConsentForm, WithdrawConsentForm } from '@/components/registration/PatientForms';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { birthLabel } from '@/lib/registration/birth';
import { CARE_PURPOSE } from '@/lib/registration/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const linksSchema = z.object({
  as_caregiver: z.array(
    z.object({ id: z.string(), patient_id: z.string().nullable(), can_consent: z.boolean() }),
  ),
});

/**
 * A record the signed-in person may read: their own, or one they are an effective caregiver of. The database
 * decides (RLS, migration 0023). Any other id, existing or not, gets the same "not available" answer. A caregiver
 * allowed to consent (a verified parent or guardian) manages the child's sharing with clinicians here.
 */
export default async function PatientRecordPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  await resolveLocaleParam(params);
  const t = await getTranslations('registration');
  const format = await getFormatter();
  const parsed = z.guid().safeParse(id);
  const supabase = await createSupabaseServerClient();
  const patient = parsed.success
    ? await supabase
        .schema('patient')
        .from('patient')
        .select('id, jorapha_id, person_id')
        .eq('id', parsed.data)
        .eq('status', 'active')
        .maybeSingle()
    : { data: null, error: null };
  if (patient.error) throw new Error('could not read the record');
  const person = patient.data
    ? await supabase
        .schema('identity')
        .from('person')
        .select(
          'family_name, given_names, birth_date, birth_date_precision, sex, village_or_quarter',
        )
        .eq('id', patient.data.person_id)
        .maybeSingle()
    : { data: null, error: null };
  if (person.error) throw new Error('could not read the record');

  let consentPart: React.ReactNode = null;
  if (patient.data && person.data) {
    const patientId = patient.data.id;
    const now = new Date().toISOString();
    const [links, policy, consent] = await Promise.all([
      supabase.schema('api').rpc('my_care_links'),
      supabase
        .schema('patient')
        .from('registration_policy')
        .select('privacy_notice_version')
        .maybeSingle(),
      supabase
        .schema('patient')
        .from('consent')
        .select('id, period_start')
        .eq('patient_id', patient.data.id)
        .eq('purpose', CARE_PURPOSE)
        .eq('status', 'active')
        .is('recipient_organization_id', null)
        .is('recipient_practitioner_role_id', null)
        .lte('period_start', now)
        .or(`period_end.is.null,period_end.gt.${now}`)
        .order('period_start', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (links.error || policy.error || consent.error) throw new Error('could not read the record');
    const link = linksSchema
      .parse(links.data)
      .as_caregiver.find((l) => l.patient_id === patientId && l.can_consent);
    const version = policy.data?.privacy_notice_version;
    if (link) {
      consentPart = (
        <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
          <h2 className="text-xl font-semibold">{t('record.consentTitle')}</h2>
          <p className="text-sm text-ink-600">{t('consent.legalReview')}</p>
          <p>{t('consent.explain')}</p>
          {consent.data ? (
            <>
              <p className="font-medium">
                {t('consent.on', {
                  date: format.dateTime(new Date(consent.data.period_start), {
                    dateStyle: 'medium',
                  }),
                })}
              </p>
              <WithdrawConsentForm
                consentId={consent.data.id}
                grantorLinkId={link.id}
                patientId={patient.data.id}
              />
            </>
          ) : (
            <>
              <p className="font-medium">{t('consent.off')}</p>
              {version ? (
                <GiveConsentForm
                  patientId={patient.data.id}
                  noticeVersion={version}
                  grantorLinkId={link.id}
                />
              ) : null}
            </>
          )}
        </section>
      );
    }
  }
  const born = person.data
    ? birthLabel(person.data.birth_date, person.data.birth_date_precision, (d, o) =>
        format.dateTime(d, o),
      )
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('record.title')}</h1>
      {patient.data && person.data && born ? (
        <>
          <section className="space-y-2 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
            <h2 className="text-xl font-semibold">{t('record.details')}</h2>
            <p className="text-lg font-medium" data-testid="record-name">
              {`${person.data.given_names} ${person.data.family_name}`}
            </p>
            <p>{t(born.key, born.values)}</p>
            <p>{t(`sex.${person.data.sex as 'female' | 'male' | 'other' | 'unknown'}`)}</p>
            {person.data.village_or_quarter ? <p>{person.data.village_or_quarter}</p> : null}
            <p className="font-mono">
              {t('profile.joraphaId', { id: patient.data.jorapha_id ?? '' })}
            </p>
          </section>
          {consentPart}
          <AccessHistory patientId={patient.data.id} />
        </>
      ) : (
        <p className="rounded-lg bg-brand-50 px-4 py-3" data-testid="record-unavailable">
          {t('record.unavailable')}
        </p>
      )}
      <Link
        href="/patient/family"
        className="inline-block font-medium text-brand-700 hover:underline"
      >
        {t('record.back')}
      </Link>
    </div>
  );
}
