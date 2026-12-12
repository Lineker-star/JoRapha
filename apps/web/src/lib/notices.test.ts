import { messages } from '@jorapha/i18n';
import { describe, expect, it } from 'vitest';

import { noticeHref, noticeIcon } from './notices';

const codes = Object.keys(messages.fr.credentialing.notices.templates);

describe('notices', () => {
  it('never send a patient to a staff page for what patients receive', () => {
    for (const code of [
      'appointment_confirmed',
      'appointment_cancelled',
      'consultation_message',
      'referral_status',
      'lab_result_available',
      'lab_specimen_rejected',
      'prescription_decided',
      'medication_reminder',
      'payment_received',
      'refund_processed',
      'caregiver_requested',
    ])
      expect(noticeHref(code, ['patient']), code).toMatch(/^\/patient/);
  });

  it('send a clinician to their own schedule', () => {
    expect(noticeHref('appointment_cancelled', ['clinician'])).toBe('/clinician/schedule');
    expect(noticeHref('consultation_message', ['patient', 'clinician'])).toBe(
      '/clinician/schedule',
    );
  });

  it('have no link for an unknown code, and always a picture', () => {
    expect(noticeHref('something_new', ['patient'])).toBeNull();
    for (const code of codes) expect(noticeIcon(code)).toBeTruthy();
  });
});
