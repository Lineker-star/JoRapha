import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { ActionForm } from '@/components/ui/ActionForm';
import { buttonClass } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import {
  closeRequest,
  hideMessage,
  passRequest,
  replyToRequest,
  takeRequest,
} from '@/lib/support/actions';
import { requestTone, type SupportThread } from '@/lib/support/rules';

import { Field } from '@/components/auth/FormParts';

import { Emergency, TextArea } from './Fields';

/** One request: its messages and what the reader may do. `staff` is the team's page, with notes. */
export async function Thread({
  thread,
  staff,
  admin = false,
}: {
  thread: SupportThread;
  staff: boolean;
  admin?: boolean;
}) {
  const t = await getTranslations('support');
  const errors = (await getMessages()).support.errors;
  const format = await getFormatter();
  const { request: r, messages } = thread;
  const hidden = { requestId: r.id };
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-5">
      <p className="flex flex-wrap items-center gap-2 text-sm text-ink-600">
        <Badge tone={requestTone(r.status, staff)}>
          {t(staff ? `staffStatus.${r.status}` : `status.${r.status}`)}
        </Badge>
        {[t('number', { number: r.number }), t(`category.${r.category}`)].join(' · ')}
      </p>
      <ol className="space-y-3">
        {messages.map((m) => {
          const own = m.from_staff === staff;
          return (
            <li
              key={m.id}
              className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                m.internal
                  ? 'border border-dashed border-amber-300 bg-amber-50'
                  : own
                    ? 'bg-brand-50'
                    : 'border border-slate-200/80 bg-white shadow-card'
              } ${own ? 'ml-auto' : ''}`}
            >
              <p className="text-xs font-semibold text-ink-700">
                {m.internal ? `${t('staff.note')} · ` : ''}
                {staff
                  ? (m.author_name ?? t('noName'))
                  : t(m.from_staff ? 'thread.team' : 'thread.me')}
              </p>
              <p className="mt-1 break-words whitespace-pre-line text-ink-900">
                {m.hidden ? <em className="text-ink-600">{t('thread.hidden')}</em> : m.body}
              </p>
              <p className="mt-1 text-xs text-ink-600">
                <time dateTime={m.created_at}>
                  {format.dateTime(new Date(m.created_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: TIME_ZONE,
                  })}
                </time>
              </p>
              {admin && !m.hidden ? (
                <details className="mt-1">
                  <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-brand-800">
                    {t('staff.hide')}
                  </summary>
                  <ActionForm
                    action={hideMessage}
                    errors={errors}
                    hidden={{ messageId: m.id }}
                    tone="secondary"
                    submitLabel={t('staff.hideConfirm')}
                  >
                    <Field
                      name="reason"
                      label={t('staff.hideReason')}
                      hint={t('staff.hideText')}
                      required
                      minLength={5}
                      maxLength={200}
                      autoComplete="off"
                    />
                  </ActionForm>
                </details>
              ) : null}
            </li>
          );
        })}
      </ol>
      <ActionForm
        action={replyToRequest}
        errors={errors}
        hidden={staff ? { ...hidden, lastSeenId: messages.at(-1)?.id ?? r.id } : hidden}
        infos={{ newer: t('staff.newer') }}
        idField="messageId"
        submitLabel={t('thread.send')}
        doneMessage={t('thread.sent')}
        className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
      >
        {staff ? <p className="text-sm text-ink-700">{t('staff.harm')}</p> : null}
        <Emergency />
        <TextArea
          label={t(staff ? 'staff.answer' : 'thread.write')}
          hint={t(staff ? 'staff.hint' : r.status === 'closed' ? 'thread.reopens' : 'noHealth')}
        />
        {staff ? (
          <label className="flex min-h-12 items-center gap-3 text-sm text-ink-900">
            <input type="checkbox" name="internal" value="yes" className="h-5 w-5" />
            {t('staff.internal')}
          </label>
        ) : null}
      </ActionForm>
      <div className="flex flex-wrap gap-3">
        {staff && !r.assigned_to_me && r.status !== 'closed' ? (
          <ActionForm
            action={takeRequest}
            errors={errors}
            hidden={hidden}
            tone="secondary"
            submitLabel={t('staff.take')}
          />
        ) : null}
        {(staff ? r.status === 'waiting' : r.status !== 'closed') ? (
          <ActionForm
            action={closeRequest}
            errors={errors}
            hidden={hidden}
            tone="secondary"
            submitLabel={t(staff ? 'staff.close' : 'thread.close')}
          />
        ) : null}
        {staff && !r.admins_only ? (
          <ActionForm
            action={passRequest}
            errors={errors}
            hidden={hidden}
            tone="secondary"
            submitLabel={t('staff.pass')}
          />
        ) : null}
        {staff ? (
          <Link href={`/admin/incidents?request=${r.id}`} className={buttonClass('secondary')}>
            {t('staff.incident')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
