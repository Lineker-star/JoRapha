/**
 * Template linter (Step 5.3, migration 0039 private.template_problem). Push and SMS text is ONLY the neutral sentence:
 * never a diagnosis, test name, medicine name or specialty, because lock screens and shared phones show it.
 */
export const NEUTRAL_NOTIFICATION = {
  fr: 'Vous avez un nouveau message dans JoRapha.',
  en: 'You have a new message in JoRapha.',
} as const;

export type NotificationChannel = 'in_app' | 'push' | 'sms' | 'email';

export function notificationTextProblem(
  channel: NotificationChannel,
  locale: 'fr' | 'en',
  text: string,
): 'empty' | 'not_neutral' | 'too_long' | null {
  if (!text.trim()) return 'empty';
  if ((channel === 'push' || channel === 'sms') && text.trim() !== NEUTRAL_NOTIFICATION[locale])
    return 'not_neutral';
  if (channel === 'sms' && text.length > 160) return 'too_long';
  if (text.length > 1000) return 'too_long';
  return null;
}
