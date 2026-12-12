'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useRef, useState, useTransition } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { inputClass } from '@/components/content/ContentForm';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { askAssistant } from '@/lib/assistant/actions';
// The same rules as the gateway, on the device: the alert must not wait for the network.
import { hasDangerSign } from '../../../../../supabase/functions/ai-gateway/danger';
import { ASSISTANT_SYMPTOMS, type AssistantReply, type AssistantTask } from '@/lib/assistant/rules';

export interface PrescriptionChoice {
  id: string;
  medicine: string;
  /** Dose, frequency, duration and instructions exactly as the clinician wrote them. */
  original: string;
}

export interface PersonChoice {
  id: string;
  name: string;
}

/**
 * One question, one answer: no conversation is kept. A danger sign replaces the answer with the emergency notice
 * (passed in by the server, so the text is the platform's own and never the model's).
 */
export function AssistantForm({
  task,
  prescriptions = [],
  people = [],
  emergency,
}: {
  task: AssistantTask;
  prescriptions?: PrescriptionChoice[];
  /** prepare_visit: who the visit is for. */
  people?: PersonChoice[];
  emergency: ReactNode;
}) {
  const t = useTranslations('assistant');
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [reply, setReply] = useState<AssistantReply | 'invalid' | null>(null);
  const [explained, setExplained] = useState<PrescriptionChoice | null>(null);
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
            const danger = hasDangerSign(
              String(data.get('question') ?? ''),
              data.getAll('symptoms').map(String),
            );
            setReply(danger ? { outcome: 'escalate' } : null);
            setExplained(prescriptions.find((p) => p.id === data.get('documentId')) ?? null);
            start(async () => {
              // With a danger sign the call only records the alert: no answer may replace it.
              const r = await askAssistant(data).catch(() => ({ outcome: 'unavailable' }) as const);
              if (danger) return;
              setReply('invalid' in r ? 'invalid' : r);
              result.current?.focus();
            });
            if (danger) result.current?.focus();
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
            {task === 'prepare_visit' ? (
              <label className={label}>
                {t('forWhom')}
                <select name="patientId" className={`${inputClass} font-normal`}>
                  <option value="">{t('notSaid')}</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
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
            {explained ? (
              <div className="mt-3 rounded-xl border border-slate-300 p-3">
                <h3 className="text-sm font-semibold">{t('answer.original')}</h3>
                <p className="font-semibold">{explained.medicine}</p>
                <p className="whitespace-pre-line">{explained.original}</p>
              </div>
            ) : null}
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
        {outcome && outcome !== 'answer' && outcome !== 'escalate' ? (
          <div className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
            <p className="font-semibold">{t('ifWorse')}</p>
            <Link href="/directory" className={buttonClass('secondary')}>
              {t('escalate.directory')}
            </Link>
          </div>
        ) : null}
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
