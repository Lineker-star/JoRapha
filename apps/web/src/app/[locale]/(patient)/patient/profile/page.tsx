import { getFormatter, getTranslations } from 'next-intl/server';

import {
  AddContactForm,
  ContactForm,
  CorrectionForm,
  EndContactForm,
} from '@/components/registration/PatientForms';
import { SyntheticNotice } from '@/components/registration/SyntheticNotice';
import { PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { birthLabel } from '@/lib/registration/birth';
import { loadMe } from '@/lib/registration/load';
import { createSupabaseServerClient } from '@/lib/supabase/server';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** My details, how to reach me and my emergency contacts. */
export default async function ProfilePage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const tp = await getTranslations('profilePage');
  const t = await getTranslations('registration');
  const format = await getFormatter();
  const { me, synthetic } = await loadMe();
  if (!me) return redirect({ href: '/patient', locale });
  const p = me.person;
  const supabase = await createSupabaseServerClient();
  const [contacts, correction] = await Promise.all([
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
  ]);
  if (contacts.error || correction.error) throw new Error('could not read the record');
  const born = birthLabel(p.birth_date, p.birth_date_precision, (d, o) => format.dateTime(d, o));

  return (
    <>
      <PageHeader title={tp('title')} intro={tp('intro')} icon="user" />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        {synthetic ? <SyntheticNotice /> : null}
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
      </div>
    </>
  );
}
