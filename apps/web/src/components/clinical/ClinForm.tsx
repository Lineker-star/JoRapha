'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { useRouter } from '@/i18n/navigation';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import type { ClinActionState } from '@/lib/clinical/actions';

/** Errors that may mean the write never arrived: retry with the same ids (OFF-004). */
const RETRYABLE = new Set(['tryAgain', 'rateLimited']);

/**
 * Form for a documentation action. Ids listed in `ids` are created once in the browser and sent again unchanged on a
 * retry, so a lost answer never records an entry twice (OFF-004); they are renewed after a success or a final refusal.
 * `submits` adds extra submit buttons that set a field (for example "save draft" / "sign").
 */
export function ClinForm({
  action,
  submitLabel,
  ids = [],
  tone = 'primary',
  doneMessage,
  className = 'space-y-4',
  hidden = {},
  extraSubmit,
  resetOnDone = true,
  renderState,
  children,
}: {
  action: (prev: ClinActionState, form: FormData) => Promise<ClinActionState>;
  submitLabel: string;
  ids?: readonly string[];
  tone?: ButtonTone;
  doneMessage?: string | undefined;
  className?: string;
  hidden?: Record<string, string>;
  extraSubmit?: { label: string; name: string; value: string; tone?: ButtonTone } | undefined;
  resetOnDone?: boolean;
  /** Extra fields that depend on the last answer (for example a field shown only after a refusal). */
  renderState?: ((state: ClinActionState) => ReactNode) | undefined;
  children?: ReactNode;
}) {
  const t = useTranslations('clinical');
  const locale = useLocale() as Locale;
  const current = useRef<Record<string, string> | null>(null);
  const router = useRouter();
  // Set while the last attempt got no final answer: it may have been recorded.
  const unsure = useRef(false);
  // Set when the form was edited after such an attempt: the first press then only reloads and warns.
  const editedWhileUnsure = useRef(false);
  // Set when the form was edited while a send was still in flight (the fields stay editable).
  const editedWhilePending = useRef(false);
  const [checkFirst, setCheckFirst] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(
    async (prev: ClinActionState, form: FormData): Promise<ClinActionState> => {
      let result: ClinActionState;
      try {
        result = await action(prev, form);
      } catch {
        // No answer (network lost): keep the same ids so the retry is recognised.
        unsure.current = true;
        if (editedWhilePending.current) {
          // What is on screen is not what was sent: new ids, and check first (see onChange).
          current.current = null;
          editedWhileUnsure.current = true;
        }
        editedWhilePending.current = false;
        return { error: 'tryAgain' };
      }
      if (result.done || (result.error && !RETRYABLE.has(result.error))) {
        current.current = null;
        unsure.current = false;
        editedWhileUnsure.current = false;
      } else if (result.error) {
        unsure.current = true;
        if (editedWhilePending.current) {
          current.current = null;
          editedWhileUnsure.current = true;
        }
      }
      editedWhilePending.current = false;
      if (result.done && resetOnDone) formRef.current?.reset();
      return result;
    },
    {},
  );

  return (
    <form
      ref={formRef}
      className={className}
      // Changing what was typed makes it a new write with new ids (OFF-004): reusing the ids of an attempt that may
      // already be recorded would return that record's receipt and show the edited version as saved when it is not.
      // After an attempt with no final answer, an unchanged resend keeps its ids (never recorded twice); an edited
      // one first reloads the page and warns that the earlier version may be there, and is sent only on a second
      // press, so a second prescription, entry or referral is only ever recorded knowingly.
      onChange={() => {
        if (pending) {
          editedWhilePending.current = true;
          return;
        }
        current.current = null;
        if (unsure.current) editedWhileUnsure.current = true;
        setCheckFirst(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if (editedWhileUnsure.current && !checkFirst) {
          setCheckFirst(true);
          router.refresh();
          return;
        }
        editedWhileUnsure.current = false;
        unsure.current = false;
        setCheckFirst(false);
        current.current ??= Object.fromEntries(ids.map((n) => [n, crypto.randomUUID()]));
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const data = new FormData(event.currentTarget);
        if (submitter?.name) data.set(submitter.name, submitter.value);
        for (const [name, value] of Object.entries(current.current)) data.set(name, value);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {renderState ? renderState(state) : null}
      <div aria-live="polite">
        {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
        {checkFirst ? (
          <FormMessage tone="error">{t('errors.checkFirst')}</FormMessage>
        ) : state.error && RETRYABLE.has(state.error) && ids.length > 0 ? (
          <FormMessage tone="info">{t('errors.maybeSaved')}</FormMessage>
        ) : null}
        {state.conflicts?.length ? (
          <ul className="mt-2 space-y-1 rounded-lg border-2 border-red-600 bg-red-50 p-3 text-red-900">
            {state.conflicts.map((c) => (
              <li key={c.code} className="font-semibold">
                {locale === 'fr' ? c.display_fr : c.display_en}
                {c.criticality === 'high' ? ` (${t('orders.allergy.high')})` : null}
              </li>
            ))}
          </ul>
        ) : null}
        {state.done && doneMessage ? <FormMessage tone="info">{doneMessage}</FormMessage> : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
          {submitLabel}
        </button>
        {extraSubmit ? (
          <button
            type="submit"
            name={extraSubmit.name}
            value={extraSubmit.value}
            disabled={pending}
            className={buttonClass(extraSubmit.tone ?? 'secondary')}
          >
            {extraSubmit.label}
          </button>
        ) : null}
      </div>
    </form>
  );
}

const inputClass =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100';

export function SelectField({
  label,
  name,
  options,
  required = false,
  placeholder,
}: {
  label: string;
  name: string;
  options: readonly { value: string; label: string }[];
  required?: boolean;
  placeholder?: string | undefined;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <select name={name} required={required} defaultValue="" className={inputClass}>
        {placeholder !== undefined ? (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        ) : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextField({
  label,
  name,
  type = 'text',
  required = false,
  hint,
  min,
  max,
  step,
  maxLength,
}: {
  label: string;
  name: string;
  type?: 'text' | 'number' | 'date';
  required?: boolean;
  hint?: string | undefined;
  min?: number | string | undefined;
  max?: number | string | undefined;
  step?: string | undefined;
  maxLength?: number | undefined;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        min={min}
        max={max}
        step={step}
        maxLength={maxLength}
        className={inputClass}
      />
      {hint ? <span className="mt-1 block text-sm text-ink-600">{hint}</span> : null}
    </label>
  );
}

export function TextArea({
  label,
  name,
  required = false,
  rows = 4,
  defaultValue,
  minLength,
  maxLength,
}: {
  label: string;
  name: string;
  required?: boolean;
  rows?: number;
  defaultValue?: string | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <textarea
        name={name}
        required={required}
        rows={rows}
        defaultValue={defaultValue}
        minLength={minLength}
        maxLength={maxLength}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
      />
    </label>
  );
}
