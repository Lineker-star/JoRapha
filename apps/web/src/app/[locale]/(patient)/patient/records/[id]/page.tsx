import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * A record the signed-in person may read: their own, or one they are an effective caregiver of. The database
 * decides (RLS, migration 0023). Any other id, existing or not, gets the same "not available" answer.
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
        .select('family_name, given_names, birth_date, sex, village_or_quarter')
        .eq('id', patient.data.person_id)
        .maybeSingle()
    : { data: null, error: null };
  if (person.error) throw new Error('could not read the record');

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">{t('record.title')}</h1>
      {patient.data && person.data ? (
        <section className="space-y-2 rounded-2xl border border-slate-200 p-5">
          <h2 className="text-xl font-semibold">{t('record.details')}</h2>
          <p className="text-lg font-medium" data-testid="record-name">
            {person.data.given_names} {person.data.family_name}
          </p>
          <p>
            {person.data.birth_date
              ? t('profile.born', {
                  date: format.dateTime(new Date(person.data.birth_date), { dateStyle: 'medium' }),
                })
              : t('profile.bornUnknown')}
          </p>
          <p>{t(`sex.${person.data.sex as 'female' | 'male' | 'other' | 'unknown'}`)}</p>
          {person.data.village_or_quarter ? <p>{person.data.village_or_quarter}</p> : null}
          <p className="font-mono">
            {t('profile.joraphaId', { id: patient.data.jorapha_id ?? '' })}
          </p>
        </section>
      ) : (
        <p className="rounded-lg bg-brand-50 px-4 py-3" data-testid="record-unavailable">
          {t('record.unavailable')}
        </p>
      )}
      <Link href="/patient" className="inline-block font-medium text-brand-700 hover:underline">
        {t('record.back')}
      </Link>
    </div>
  );
}
