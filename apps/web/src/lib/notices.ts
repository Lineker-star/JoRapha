import type { Messages } from '@jorapha/i18n';

import type { IconName } from '@/components/ui/Icon';

import type { Role } from './access';

export type NoticeCode = keyof Messages['credentialing']['notices']['templates'];

/**
 * Notices that ask the reader to do something. They are shown first, and "mark all as read" leaves them unread.
 */
const ACTION: readonly string[] = [
  'appointment_move_refused',
  'appointment_moved',
  'appointment_requested',
  'appointment_cancelled',
  'appointment_declined',
  'availability_requested',
  'caregiver_requested',
  'credential_expired',
  'credential_expiring',
  'directory_dropped',
  'directory_held',
  'directory_removal',
  'document_quarantined',
  'follow_up_assigned',
  'follow_up_due',
  'follow_up_missed',
  'follow_up_overdue',
  'follow_up_unassigned',
  'lab_request_received',
  'lab_result_available',
  'lab_result_corrected',
  'lab_result_released',
  'lab_specimen_rejected',
  'prescription_cancelled',
  'prescription_received',
  'referral_received',
  'referral_unanswered',
  'incident_opened',
  'facility_application_submitted',
  'place_change_submitted',
  'place_check_due',
  'place_closed',
  'support_answered',
  'support_received',
];
export const needsAction = (code: string) => ACTION.includes(code);

/** Those that ask for something first; otherwise the order given (newest first). */
export const byNeed = <T extends { code: string }>(list: readonly T[]): T[] => [
  ...list.filter((n) => needsAction(n.code)),
  ...list.filter((n) => !needsAction(n.code)),
];

/** Only the patient side receives these, whatever other roles the reader has. */
const PATIENT_ONLY: readonly string[] = [
  'appointment_confirmed',
  'appointment_declined',
  'appointment_moved',
  'appointment_move_refused',
  'appointment_reminder_24h',
  'appointment_reminder_1h',
];
/** A clinician who is also a patient can receive these for either side: the codes do not say which. */
const BOTH_SIDES: Readonly<Record<string, string>> = {
  appointment_cancelled: '/patient/appointments',
  consultation_message: '/patient/appointments',
  referral_status: '/patient/health',
  lab_specimen_rejected: '/patient/health',
  lab_result_corrected: '/patient/health',
};

/** Every place a notice may lead to: one link, or two when only the reader can tell which side it is about. */
export function noticeLinks(code: string, roles: readonly Role[]): string[] {
  const main = noticeHref(code, roles);
  if (!main) return [];
  const other = BOTH_SIDES[code];
  const patient = roles.includes('patient') || roles.includes('caregiver');
  return other && patient && main !== other ? [main, other] : [main];
}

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
  if (PATIENT_ONLY.includes(code)) return '/patient/appointments';
  if (code === 'follow_up_unassigned') return '/facility/follow-ups';
  if (code === 'follow_up_overdue' || code === 'follow_up_assigned') return '/clinician/follow-ups';
  if (code.startsWith('follow_up_')) return '/patient/follow-ups';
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
  if (code === 'lab_specimen_rejected' || code === 'lab_result_corrected')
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
    return roles.includes('platform_admin') ? '/admin/verification' : '/apply';
  if (code === 'support_answered') return '/account/support';
  if (code === 'support_received') return '/admin/support';
  if (code === 'incident_opened') return '/admin/incidents';
  if (code === 'facility_application_submitted') return '/admin/facilities';
  if (code === 'facility_application_decided') return '/register-facility';
  if (code === 'place_change_submitted') return '/admin/places';
  if (code === 'place_closed') return '/admin/directory';
  if (code === 'place_change_decided' || code === 'place_check_due') return '/facility/profile';
  if (code === 'practitioner_activated') return '/clinician';
  if (code === 'staff_activated') return '/facility/staff';
  return null;
}

const ICONS: [prefix: string, icon: IconName][] = [
  ['appointment_', 'calendar'],
  ['availability_', 'clock'],
  ['consultation_', 'message'],
  ['support_', 'message'],
  ['incident_', 'alert'],
  ['follow_up_', 'clipboard'],
  ['referral_', 'share'],
  ['lab_', 'flask'],
  ['prescription_', 'pill'],
  ['medication_', 'pill'],
  ['payment_', 'wallet'],
  ['refund_', 'wallet'],
  ['caregiver_', 'users'],
  ['directory_', 'mapPin'],
  ['place_', 'building'],
  ['facility_', 'building'],
];
export const noticeIcon = (code: string): IconName =>
  ICONS.find(([prefix]) => code.startsWith(prefix))?.[1] ?? 'bell';
