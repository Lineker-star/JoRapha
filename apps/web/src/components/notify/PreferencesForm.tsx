'use client';

import { useTranslations } from 'next-intl';
import { startTransition, useActionState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { type NotifyState, savePreferences } from '@/lib/notify/actions';

export interface Prefs {
  push_enabled: boolean;
  sms_enabled: boolean;
  sms_consent_at: string | null;
  email_enabled: boolean;
  quiet_start: string | null;
  quiet_end: string | null;
  locale: 'fr' | 'en';
  channels: Record<string, boolean>;
}

/** Channels, quiet hours and language. Push and SMS only ever say "You have a new message in JoRapha". */
export function PreferencesForm({ prefs }: { prefs: Prefs }) {
  const t = useTranslations('notify');
  const tl = useTranslations('locales');
  const [state, run, pending] = useActionState(
    async (prev: NotifyState, form: FormData): Promise<NotifyState> => {
      try {
        return await savePreferences(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  const box = 'h-5 w-5';
  const input =
    'min-h-12 rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';
  const channel = (name: 'push' | 'sms' | 'email', checked: boolean) => (
    <label className="flex min-h-12 items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={checked} className={`${box} mt-1`} />
      <span>
        <span className="font-semibold text-ink-900">{t(`channel.${name}`)}</span>
        <span className="block text-sm text-ink-600">
          {prefs.channels[name] ? t(`channel.${name}Help`) : t('channel.notYet')}
        </span>
      </span>
    </label>
  );
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <p className="rounded-xl bg-brand-50 p-3 text-sm text-ink-800">{t('neutral')}</p>
      <fieldset className="space-y-2">
        <legend className="text-lg font-semibold text-ink-900">{t('channels')}</legend>
        <p className="text-sm text-ink-600">{t('inApp')}</p>
        {channel('push', prefs.push_enabled)}
        {channel('sms', prefs.sms_enabled)}
        <label className="ml-8 flex min-h-12 items-start gap-3 text-sm text-ink-800">
          <input
            type="checkbox"
            name="smsConsent"
            defaultChecked={Boolean(prefs.sms_consent_at)}
            className={`${box} mt-0.5`}
          />
          {t('smsConsent')}
        </label>
        {channel('email', prefs.email_enabled)}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-lg font-semibold text-ink-900">{t('quiet')}</legend>
        <p className="text-sm text-ink-600">{t('quietHelp')}</p>
        <div className="flex flex-wrap gap-4">
          <label className="text-sm font-semibold text-ink-900">
            {t('from')}
            <input
              type="time"
              name="quietStart"
              defaultValue={prefs.quiet_start?.slice(0, 5) ?? ''}
              className={`block ${input}`}
            />
          </label>
          <label className="text-sm font-semibold text-ink-900">
            {t('to')}
            <input
              type="time"
              name="quietEnd"
              defaultValue={prefs.quiet_end?.slice(0, 5) ?? ''}
              className={`block ${input}`}
            />
          </label>
        </div>
      </fieldset>
      <label className="block text-sm font-semibold text-ink-900">
        {t('language')}
        <select name="locale" defaultValue={prefs.locale} className={`block ${input}`}>
          <option value="fr">{tl('fr')}</option>
          <option value="en">{tl('en')}</option>
        </select>
      </label>
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{t('saved')}</FormMessage> : null}
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={buttonClass('primary')}
      >
        {t('save')}
      </button>
    </form>
  );
}
