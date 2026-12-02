'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import {
  type ReactNode,
  type SelectHTMLAttributes,
  startTransition,
  useEffect,
  type TextareaHTMLAttributes,
  useActionState,
  useRef,
  useState,
} from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import {
  type ActionState,
  openDocument,
  requestDocumentUpload,
  sealDocument,
} from '@/lib/credentialing/actions';
import {
  type CredentialingError,
  DOCUMENT_EXTENSIONS,
  DOCUMENT_URL_SECONDS,
  MAX_DOCUMENT_BYTES,
} from '@/lib/credentialing/rules';

import { buttonClass, type ButtonTone } from './buttonClass';

const control =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100';

export function SelectField({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <select {...props} className={control}>
        {children}
      </select>
    </label>
  );
}

export function TextAreaField({
  label,
  ...props
}: { label: string } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <textarea rows={3} {...props} className={`${control} py-2`} />
    </label>
  );
}

/**
 * Form for a server action. React empties a <form action> after every run, even when the action returned an
 * error; submitting through onSubmit keeps what the person typed.
 */
export function ActionForm({
  action,
  submitLabel,
  tone = 'primary',
  disabled = false,
  hideSubmit = false,
  className = 'space-y-4',
  children,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  submitLabel: string;
  tone?: ButtonTone;
  disabled?: boolean;
  hideSubmit?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('credentialing');
  const locale = useLocale() as Locale;
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || disabled || hideSubmit) return;
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {children}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{t('saved')}</FormMessage> : null}
      {hideSubmit ? null : (
        <button
          type="submit"
          disabled={pending || disabled}
          aria-busy={pending}
          className={buttonClass(tone)}
        >
          {submitLabel}
        </button>
      )}
    </form>
  );
}

type UploadState =
  | { step: 'empty' }
  | { step: 'uploading' }
  | { step: 'uploaded'; path: string }
  | { step: 'failed'; error: CredentialingError };

/**
 * Document field: uploads straight to the private bucket with a one-time URL, then keeps only the stored path.
 * It says "uploaded" only once the document is checked and sealed. `onBusyChange` lets the form wait for the upload.
 */
export function DocumentField({
  name,
  label,
  onBusyChange,
}: {
  name: string;
  label: string;
  onBusyChange?: (busy: boolean) => void;
}) {
  const t = useTranslations('credentialing');
  const [state, setState] = useState<UploadState>({ step: 'empty' });
  // Only the latest chosen file counts if the person changes their mind during an upload.
  const attempt = useRef(0);

  async function upload(file: File | undefined) {
    const current = ++attempt.current;
    const update = (next: UploadState) => {
      if (current !== attempt.current) return;
      setState(next);
      onBusyChange?.(next.step === 'uploading');
    };
    if (!file) return update({ step: 'empty' });
    if (!(file.type in DOCUMENT_EXTENSIONS) || file.size === 0 || file.size > MAX_DOCUMENT_BYTES) {
      return update({ step: 'failed', error: 'invalidDocument' });
    }
    update({ step: 'uploading' });
    try {
      const ticket = await requestDocumentUpload({ type: file.type, size: file.size });
      if ('error' in ticket) return update({ step: 'failed', error: ticket.error });
      const response = await fetch(ticket.url, {
        method: 'PUT',
        headers: { 'content-type': file.type, 'x-upsert': 'false' },
        body: file,
      });
      if (!response.ok) return update({ step: 'failed', error: 'uploadFailed' });
      const sealed = await sealDocument(ticket.path);
      update(
        sealed.done
          ? { step: 'uploaded', path: ticket.path }
          : { step: 'failed', error: sealed.error ?? 'uploadFailed' },
      );
    } catch {
      update({ step: 'failed', error: 'uploadFailed' });
    }
  }

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="text-sm font-medium text-ink-900">{label}</span>
        <input
          type="file"
          required
          accept={Object.keys(DOCUMENT_EXTENSIONS).join(',')}
          onChange={(event) => void upload(event.currentTarget.files?.[0])}
          className="mt-1 block min-h-12 w-full py-2 text-base"
        />
        <span className="block text-sm text-ink-600">{t('document.hint')}</span>
      </label>
      <input
        type="hidden"
        name={`${name}.evidencePath`}
        value={state.step === 'uploaded' ? state.path : ''}
      />
      {state.step === 'uploading' ? (
        <FormMessage tone="info">{t('document.uploading')}</FormMessage>
      ) : null}
      {state.step === 'uploaded' ? (
        <FormMessage tone="info">{t('document.uploaded')}</FormMessage>
      ) : null}
      {state.step === 'failed' ? (
        <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage>
      ) : null}
    </div>
  );
}

/** Shows the link only while it works. Give it key={url}: each new link starts its own countdown. */
function DocumentLink({ url }: { url: string }) {
  const t = useTranslations('credentialing');
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), DOCUMENT_URL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, []);
  if (expired) return <FormMessage tone="info">{t('document.linkExpired')}</FormMessage>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block font-medium text-brand-700 underline"
    >
      {t('document.open')}
    </a>
  );
}

/** Reviewer: asks for a 5-minute link, then shows it (a click opens it, so no pop-up is blocked). */
export function OpenDocument({ credentialId }: { credentialId: string }) {
  const t = useTranslations('credentialing');
  const [state, action, pending] = useActionState(openDocument, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="credentialId" value={credentialId} />
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={buttonClass('secondary')}
      >
        {t('document.getLink')}
      </button>
      {state.url ? <DocumentLink key={state.url} url={state.url} /> : null}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
    </form>
  );
}
