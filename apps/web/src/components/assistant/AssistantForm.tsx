'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useRef, useState, useTransition } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { inputClass } from '@/components/content/ContentForm';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { askAssistant } from '@/lib/assistant/actions';
import { ASSISTANT_SYMPTOMS, type AssistantReply, type AssistantTask } from '@/lib/assistant/rules';

export interface PrescriptionChoice {
  id: string;
  medicine: string;
  /** Dose, frequency, duration and instructions exactly as the clinician wrote them. */
  original: string;
}

/**
 * One question, one answer: no conversation is kept. A danger sign replaces the answer with the emergency notice
 * (passed in by the server, so the text is the platform's own and never the model's).
 */
export function AssistantForm({
  task,
  prescriptions = [],
  emergency,
}: {
  task: AssistantTask;
  prescriptions?: PrescriptionChoice[];
  emergency: ReactNode;
}) {
  const t = useTranslations('assistant');
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [reply, setReply] = useState<AssistantReply | 'invalid' | null>(null);
  const result = useRef<HTMLDivElement>(null);
  const answer = reply === 'invalid' ? null : reply;
  const outcome = answer?.outcome;
  const document = task === 'explain_document';
  const label = 'block text-sm font-semibold text-ink-900';

  return (
    <div className="space-y-6">
      <Card>
        <form
          className="space-y-5"
          // An answer belongs to what was asked: any change removes it.
          onChange={() => setReply(null)}
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            const data = new FormData(event.currentTarget);
            setReply(data.getAll('symptoms').length > 0 ? { outcome: 'escalate' } : null);
            start(async () => {
              try {
                const r = await askAssistant(data);
                setReply('invalid' in r ? 'invalid' : r);
              } catch {
                setReply({
                  outcome: data.getAll('symptoms').length > 0 ? 'escalate' : 'unavailable',
                });
              }
              result.current?.focus();
            });
          }}
        >
          <input type="hidden" name="task" value={task} />
          <input type="hidden" name="locale" value={locale} />
          <fieldset disabled={pending} className="space-y-5">
            <fieldset>
              <legend className={label}>{t('symptoms.title')}</legend>
              <div className="mt-1 grid sm:grid-cols-2">
                {ASSISTANT_SYMPTOMS.map((s) => (
                  <label key={s} className="flex min-h-12 items-center gap-3">
                    <input type="checkbox" name="symptoms" value={s} className="h-5 w-5 shrink-0" />
                    {t(`symptoms.${s}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            {document ? (
              <fieldset className="space-y-2">
                <legend className={label}>{t('chooseDocument')}</legend>
                {prescriptions.map((p) => (
                  <label
                    key={p.id}
                    className="flex min-h-12 items-start gap-3 rounded-xl border border-slate-200 p-3"
                  >
                    <input
                      type="radio"
                      name="documentId"
                      value={p.id}
                      className="mt-0.5 h-5 w-5 shrink-0"
                    />
                    <span>
                      <span className="font-semibold">{p.medicine}</span>
                      <span className="block text-sm whitespace-pre-line text-ink-600">
                        {p.original}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            <label className={label}>
              {document ? t('questionOptional') : t('question')}
              <textarea
                name="question"
                rows={4}
                maxLength={1000}
                className={`${inputClass} py-3 font-normal`}
              />
            </label>
            <p className="text-sm text-ink-600">{t('noNames')}</p>
            <button
              type="submit"
              disabled={pending}
              aria-busy={pending}
              className={buttonClass('primary')}
            >
              {t('submit')}
            </button>
          </fieldset>
        </form>
      </Card>

      <div ref={result} tabIndex={-1} aria-live="polite" className="space-y-4 outline-none">
        {pending && outcome !== 'escalate' ? (
          <FormMessage tone="info">{t('waiting')}</FormMessage>
        ) : null}
        {reply === 'invalid' ? <FormMessage tone="error">{t('invalid')}</FormMessage> : null}
        {outcome === 'escalate' ? (
          <div role="alert" className="space-y-4 rounded-2xl border-2 border-red-600 p-5">
            <h2 className="text-xl font-bold text-red-800">{t('escalate.title')}</h2>
            {emergency}
            <Link href="/directory" className={buttonClass('accent')}>
              {t('escalate.directory')}
            </Link>
          </div>
        ) : null}
        {outcome === 'answer' ? (
          <Card>
            <h2 className="text-lg font-semibold">{t('answer.title')}</h2>
            <p className="mt-2 whitespace-pre-line text-ink-800">{answer?.text}</p>
            {answer?.citations?.length ? (
              <>
                <h3 className="mt-4 text-sm font-semibold">{t('answer.sources')}</h3>
                <ul className="list-disc pl-5 text-sm text-ink-600">
                  {answer.citations.map((c) => (
                    <li key={c.assetId}>
                      {t('answer.source', { title: c.title, version: c.version })}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className="mt-4 text-sm font-medium text-ink-900">
              {document ? t('answer.checkDocument') : t('answer.check')}
            </p>
          </Card>
        ) : null}
        {outcome === 'abstain' ? (
          <FormMessage tone="info">{document ? t('abstainDocument') : t('abstain')}</FormMessage>
        ) : null}
        {outcome === 'refuse' ? <FormMessage tone="info">{t('refuse')}</FormMessage> : null}
        {outcome === 'unavailable' ? (
          <FormMessage tone="info">{t('unavailable')}</FormMessage>
        ) : null}
        {outcome === 'limited' ? <FormMessage tone="info">{t('limited')}</FormMessage> : null}
        {outcome === 'abstain' || outcome === 'refuse' ? (
          <Link href="/patient/book" className={buttonClass('secondary')}>
            {t('book')}
          </Link>
        ) : null}
        {answer?.reference ? (
          <p className="text-xs break-all text-ink-600">
            {t('reference', { id: answer.reference })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
