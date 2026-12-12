import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { NEUTRAL_NOTIFICATION, notificationTextProblem } from './notificationText';

describe('notification text linter', () => {
  it('allows only the neutral sentence in push and SMS', () => {
    expect(notificationTextProblem('push', 'fr', NEUTRAL_NOTIFICATION.fr)).toBeNull();
    expect(notificationTextProblem('sms', 'en', NEUTRAL_NOTIFICATION.en)).toBeNull();
    expect(notificationTextProblem('sms', 'en', 'Your HIV test result is ready')).toBe(
      'not_neutral',
    );
    expect(notificationTextProblem('push', 'fr', 'Rappel : prenez votre paracétamol')).toBe(
      'not_neutral',
    );
    expect(notificationTextProblem('sms', 'fr', '')).toBe('empty');
    expect(
      notificationTextProblem('email', 'en', 'You have a new message in JoRapha. Open the app.'),
    ).toBeNull();
  });

  it('matches the database rule and the shared push text', () => {
    const sql = readFileSync(
      new URL('../../../supabase/migrations/0039_notification_service.sql', import.meta.url),
      'utf8',
    );
    expect(sql).toContain(`'${NEUTRAL_NOTIFICATION.fr}'`);
    expect(sql).toContain(`'${NEUTRAL_NOTIFICATION.en}'`);
  });
});
