import { messages } from '@jorapha/i18n';
import { describe, expect, it } from 'vitest';

import { byNeed, needsAction, noticeHref, noticeIcon, noticeLinks } from './notices';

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
      'follow_up_due',
      'follow_up_missed',
      'appointment_moved',
      'appointment_move_refused',
    ])
      expect(noticeHref(code, ['patient']), code).toMatch(/^\/patient/);
  });

  it('send a clinician to their own schedule', () => {
    expect(noticeHref('appointment_cancelled', ['clinician'])).toBe('/clinician/schedule');
    expect(noticeHref('follow_up_overdue', ['patient', 'clinician'])).toBe('/clinician/follow-ups');
    expect(noticeHref('consultation_message', ['patient', 'clinician'])).toBe(
      '/clinician/schedule',
    );
  });

  it('about my own care lead to my own pages, even for a clinician', () => {
    for (const code of ['appointment_confirmed', 'appointment_declined', 'appointment_reminder_1h'])
      expect(noticeHref(code, ['clinician', 'patient'])).toBe('/patient/appointments');
  });

  it('offer both places when the code does not say which side it is about', () => {
    expect(noticeLinks('appointment_cancelled', ['clinician', 'patient'])).toEqual([
      '/clinician/schedule',
      '/patient/appointments',
    ]);
    expect(noticeLinks('appointment_cancelled', ['clinician'])).toEqual(['/clinician/schedule']);
    expect(noticeLinks('appointment_cancelled', ['patient'])).toEqual(['/patient/appointments']);
  });

  it('put what asks for an answer first', () => {
    const list = [{ code: 'payment_received' }, { code: 'appointment_cancelled' }];
    expect(byNeed(list)[0]?.code).toBe('appointment_cancelled');
    expect(needsAction('lab_result_released')).toBe(true);
    expect(needsAction('lab_result_corrected')).toBe(true);
    expect(needsAction('payment_received')).toBe(false);
  });

  it('have no link for an unknown code, and always a picture', () => {
    expect(noticeHref('something_new', ['patient'])).toBeNull();
    for (const code of codes) expect(noticeIcon(code)).toBeTruthy();
  });
});
