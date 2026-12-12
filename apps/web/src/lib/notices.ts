import type { Messages } from '@jorapha/i18n';

import type { IconName } from '@/components/ui/Icon';

import type { Role } from './access';

export type NoticeCode = keyof Messages['credentialing']['notices']['templates'];

/** Where a notice leads. Depends on who reads it: the same code goes to patients and to clinicians. */
export function noticeHref(code: string, roles: readonly Role[]): string | null {
  const clinician = roles.includes('clinician');
  const facility = roles.includes('facility_admin');
  if (code.startsWith('directory_')) return '/admin/directory';
  if (code === 'document_quarantined') return '/admin/verification';
  if (code.startsWith('caregiver_')) return '/patient/family';
  if (code === 'identity_correction_decided') return '/patient/profile';
  if (code === 'availability_requested') return '/facility/approvals';
  if (code === 'availability_decided') return '/clinician/availability';
  if (code === 'appointment_requested') return '/clinician/schedule';
  if (code.startsWith('appointment_') || code === 'consultation_message')
    return clinician
      ? '/clinician/schedule'
      : facility
        ? '/facility/schedule'
        : '/patient/appointments';
  if (code === 'referral_received' || code === 'referral_unanswered')
    return facility && !clinician ? '/facility/referrals' : '/clinician/referrals';
  if (code === 'referral_status')
    return clinician
      ? '/clinician/referrals'
      : facility
        ? '/facility/referrals'
        : '/patient/health';
  if (code === 'lab_request_received') return '/facility/lab';
  if (code === 'lab_result_released') return '/clinician/consultations';
  if (code === 'lab_specimen_rejected')
    return clinician ? '/clinician/consultations' : '/patient/health';
  if (code === 'prescription_received') return '/facility/pharmacy';
  if (
    [
      'lab_result_available',
      'prescription_cancelled',
      'prescription_decided',
      'medication_dispensed',
      'medication_reminder',
    ].includes(code)
  )
    return '/patient/health';
  if (code.startsWith('payment_') || code === 'refund_processed')
    return facility ? '/facility/payments' : '/patient/appointments';
  if (
    code.startsWith('credential_') ||
    code.startsWith('affiliation_') ||
    code === 'verification_decision'
  )
    return '/apply';
  if (code === 'practitioner_activated') return '/clinician';
  if (code === 'staff_activated') return '/facility/staff';
  return null;
}

const ICONS: [prefix: string, icon: IconName][] = [
  ['appointment_', 'calendar'],
  ['availability_', 'clock'],
  ['consultation_', 'message'],
  ['referral_', 'share'],
  ['lab_', 'flask'],
  ['prescription_', 'pill'],
  ['medication_', 'pill'],
  ['payment_', 'wallet'],
  ['refund_', 'wallet'],
  ['caregiver_', 'users'],
  ['directory_', 'mapPin'],
];
export const noticeIcon = (code: string): IconName =>
  ICONS.find(([prefix]) => code.startsWith(prefix))?.[1] ?? 'bell';
