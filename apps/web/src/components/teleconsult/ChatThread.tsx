'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { attachmentLink, sendMessage } from '@/lib/teleconsult/actions';
import {
  ATTACHMENT_MAX_BYTES,
  attachmentPath,
  type ConnectionHint,
  isAttachmentMime,
  MESSAGE_MAX,
  type MessageError,
  needsSendApproval,
  type Thread,
} from '@/lib/teleconsult/rules';

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'unconfirmed' } // no answer: not shown as received, retried with the same id
  | { kind: 'refused'; error: MessageError }
  | { kind: 'approve' }; // a large file waits for the user's approval (OFF-008)

function connection(): ConnectionHint | undefined {
  return (navigator as Navigator & { connection?: ConnectionHint }).connection;
}

/** The message thread: delivered live by Realtime (RLS applies), sent with a client id kept until confirmed. */
export function ChatThread({ appointmentId, thread }: { appointmentId: string; thread: Thread }) {
  const t = useTranslations('teleconsult');
  const format = useFormatter();
  const router = useRouter();
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<SendState>({ kind: 'idle' });
  const pendingId = useRef<string | null>(null);
  const uploaded = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // New messages arrive through Realtime; a slow poll covers a dropped socket.
  useEffect(() => {
    const supabase = supabaseBrowser();
    const channel = supabase
      .channel(`thread-${appointmentId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'clinical',
          table: 'consultation_message',
          filter: `appointment_id=eq.${appointmentId}`,
        },
        () => router.refresh(),
      )
      .subscribe();
    const poll = window.setInterval(() => router.refresh(), 60_000);
    return () => {
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [appointmentId, router]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread.messages.length]);

  const RELATIONSHIPS = new Set([
    'parent',
    'legal_guardian',
    'spouse',
    'child',
    'sibling',
    'other',
  ]);
  const sideLabel = (m: Thread['messages'][number]) => {
    if (m.mine) return t('thread.you');
    const role =
      m.sender_side === 'caregiver' && m.relationship && RELATIONSHIPS.has(m.relationship)
        ? t('thread.caregiverOf', {
            relationship: t(`thread.relationship.${m.relationship as 'parent'}`),
          })
        : t(`thread.side.${m.sender_side}`);
    return m.sender_name ? `${m.sender_name} (${role})` : role;
  };

  async function send(approved: boolean) {
    const text = body.trim();
    if (!text && !file) return;
    if (file && !approved && !uploaded.current && needsSendApproval(file.size, connection())) {
      setState({ kind: 'approve' });
      return;
    }
    pendingId.current ??= crypto.randomUUID();
    const messageId = pendingId.current;
    setState({ kind: 'sending' });
    try {
      if (file && !uploaded.current) {
        if (!isAttachmentMime(file.type) || file.size > ATTACHMENT_MAX_BYTES) {
          setState({ kind: 'refused', error: 'invalid' });
          return;
        }
        const { error } = await supabaseBrowser()
          .storage.from('consultation-attachments')
          .upload(attachmentPath(appointmentId, messageId, file.type), file, {
            contentType: file.type,
            upsert: false,
          });
        // A file already there under this id is our own earlier attempt.
        if (error && !/exists|duplicate/i.test(error.message)) {
          setState({ kind: 'refused', error: thread.uploads_open ? 'tryAgain' : 'uploadsClosed' });
          return;
        }
        uploaded.current = true;
      }
      const result = await sendMessage({
        messageId,
        appointmentId,
        body: text,
        withAttachment: Boolean(file),
        ...(file ? { attachmentName: file.name.slice(0, 200) } : {}),
      });
      if (result.done) {
        pendingId.current = null;
        uploaded.current = false;
        setBody('');
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
        setState({ kind: 'idle' });
        router.refresh();
      } else if (result.error === 'tryAgain') {
        setState({ kind: 'unconfirmed' });
      } else {
        pendingId.current = null;
        uploaded.current = false;
        setState({ kind: 'refused', error: result.error ?? 'tryAgain' });
      }
    } catch {
      setState({ kind: 'unconfirmed' });
    }
  }

  const [openFailed, setOpenFailed] = useState(false);

  /**
   * The window is opened during the tap itself: phones block a window opened later, after the link has arrived. It is
   * cut off from this page before the file is loaded in it.
   */
  async function open(path: string) {
    setOpenFailed(false);
    const win = window.open('about:blank', '_blank');
    const link = await attachmentLink(path).catch(() => ({ error: 'notAllowed' as const }));
    if (!('url' in link)) {
      win?.close();
      setOpenFailed(true);
      return;
    }
    if (win) {
      win.opener = null;
      win.location.replace(link.url);
    } else window.location.assign(link.url);
  }

  return (
    <div className="space-y-4">
      <ol className="space-y-3" aria-live="polite" aria-label={t('thread.label')}>
        {thread.messages.length === 0 ? (
          <li className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-ink-600">
            {t('thread.empty')}
          </li>
        ) : (
          thread.messages.map((m) => (
            <li key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-sm ${
                  m.mine
                    ? 'bg-brand-200 text-brand-950'
                    : 'border border-slate-200 bg-white text-ink-900'
                }`}
              >
                <p
                  className={`text-xs font-semibold ${m.mine ? 'text-brand-900' : 'text-ink-600'}`}
                >
                  {sideLabel(m)}
                  {' · '}
                  {format.dateTime(new Date(m.created_at), {
                    dateStyle: 'short',
                    timeStyle: 'short',
                    timeZone: 'Africa/Douala',
                  })}
                </p>
                {m.body ? <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p> : null}
                {m.attachment ? (
                  <button
                    type="button"
                    onClick={() => void open(m.attachment!.path)}
                    className={`mt-2 inline-flex min-h-12 items-center gap-2 rounded-xl px-3 text-sm font-semibold underline ${
                      m.mine ? 'text-brand-950' : 'text-brand-700'
                    }`}
                  >
                    <Icon name="file" className="h-4 w-4" />
                    {t('thread.openFile', {
                      name: m.attachment.name,
                      size: Math.max(1, Math.round(m.attachment.size / 1024)),
                    })}
                  </button>
                ) : null}
              </div>
            </li>
          ))
        )}
      </ol>
      {openFailed ? (
        <p role="alert" className="text-sm font-semibold text-red-800">
          {t('thread.openFailed')}
        </p>
      ) : null}
      <div ref={endRef} />

      {thread.can_send ? (
        <form
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-card"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false);
          }}
        >
          <label htmlFor="message-body" className="block font-semibold text-ink-900">
            {t('compose.label')}
          </label>
          <textarea
            id="message-body"
            value={body}
            maxLength={MESSAGE_MAX}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
            disabled={state.kind === 'sending'}
            // After an unconfirmed send, the retry must be the very same message (same id, same text).
            readOnly={state.kind === 'unconfirmed'}
            aria-describedby={state.kind === 'unconfirmed' ? 'message-unconfirmed' : undefined}
            className="w-full rounded-xl border border-slate-300 p-3 focus:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
          />
          {thread.uploads_open ? (
            <div>
              <label htmlFor="message-file" className="block text-sm font-semibold text-ink-900">
                {t('compose.file')}
              </label>
              <input
                id="message-file"
                ref={fileInput}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                disabled={state.kind === 'sending' || state.kind === 'unconfirmed'}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setState({ kind: 'idle' });
                }}
                className="mt-1 block w-full text-sm"
              />
              <p className="mt-1 text-xs text-ink-600">{t('compose.fileHint')}</p>
            </div>
          ) : (
            <p className="text-sm text-ink-600">{t('compose.uploadsClosed')}</p>
          )}
          {state.kind === 'approve' ? (
            <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p>{t('compose.largeFile')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass('primary')}
                  onClick={() => void send(true)}
                >
                  {t('compose.sendAnyway')}
                </button>
                <button
                  type="button"
                  className={buttonClass('secondary')}
                  onClick={() => setState({ kind: 'idle' })}
                >
                  {t('compose.later')}
                </button>
              </div>
            </div>
          ) : null}
          {state.kind === 'unconfirmed' ? (
            <p
              id="message-unconfirmed"
              role="alert"
              className="text-sm font-semibold text-amber-800"
            >
              {t('compose.unconfirmed')}
            </p>
          ) : null}
          {state.kind === 'refused' ? (
            <p role="alert" className="text-sm font-semibold text-red-800">
              {t(`errors.${state.error}`)}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={state.kind === 'sending'}
            className={buttonClass('primary')}
          >
            <Icon name="message" className="h-5 w-5" />
            {state.kind === 'sending'
              ? t('compose.sending')
              : state.kind === 'unconfirmed'
                ? t('compose.retry')
                : t('compose.send')}
          </button>
        </form>
      ) : (
        <p className="rounded-2xl bg-slate-100 p-4 text-sm text-ink-700">{t('thread.closed')}</p>
      )}
    </div>
  );
}
