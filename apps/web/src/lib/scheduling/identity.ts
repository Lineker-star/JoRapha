import 'server-only';

import { getFormatter, getTranslations } from 'next-intl/server';

import { birthLabel } from '@/lib/registration/birth';

/** The patient identifiers that api.clinician_appointments returns with each visit (0048). */
export interface PatientIdentityRow {
  patient_birth_date?: string | null;
  patient_birth_precision?: string | null;
  patient_jorapha_id?: string | null;
}

/**
 * One line with the birth date (only as precise as recorded) and JoRapha ID, so the clinician can confirm the
 * right patient with two identifiers besides the name. Null for a request not yet confirmed: the database withholds
 * the identifiers then (0028 decision 5), and "unknown" would be a false statement.
 */
export async function patientIdentityLine(row: PatientIdentityRow): Promise<string | null> {
  // The precision is never null for a visit, so a null precision means the identifiers were withheld.
  if (!row.patient_birth_precision) return null;
  const tr = await getTranslations('registration');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const born = birthLabel(row.patient_birth_date, row.patient_birth_precision, (d, o) =>
    format.dateTime(d, o),
  );
  return [
    tr(born.key, born.values),
    tr('profile.joraphaId', { id: row.patient_jorapha_id ?? tc('banner.noId') }),
  ].join(' · ');
}
