import { getFormatter, getMessages, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Field } from '@/components/auth/FormParts';
import { SelectField, TextArea } from '@/components/support/Fields';
import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { addIncidentEntry, openIncident } from '@/lib/support/actions';
import { loadIncidents } from '@/lib/support/load';
import { INCIDENT_KINDS, nextStatuses, SEVERITIES, severityTone } from '@/lib/support/rules';

/** Incidents (PRD-ID-014): recorded by the platform team, followed up by administrators. Nothing is deleted. */
export default async function IncidentsPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ request?: string | string[] }> }) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  const admin = roles.includes('platform_admin');
  if (!admin && !roles.includes('platform_support')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('support');
  const errors = (await getMessages()).support.errors;
  const format = await getFormatter();
  const when = (at: string) =>
    format.dateTime(new Date(at), { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE });
  const severities = SEVERITIES.map((s) => ({ value: s, label: t(`incident.severity.${s}`) }));
  const kinds = INCIDENT_KINDS.map((k) => ({ value: k, label: t(`incident.kind.${k}`) }));
  // "Record an incident" on a support request: the incident keeps the link.
  const request = z.guid().safeParse((await searchParams).request).data;
  const infos = { nobodyTold: t('incident.nobodyTold') };
  const list = await loadIncidents();
  const incidents = list?.incidents ?? null;
  return (
    <>
      <PageHeader title={t('incident.title')} intro={t('incident.intro')} icon="alert" />
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 lg:py-8">
        <details
          open={Boolean(request)}
          className="rounded-2xl border border-slate-200/80 bg-white shadow-card"
        >
          <summary className="flex min-h-14 cursor-pointer items-center px-4 font-semibold text-brand-800">
            {t('incident.new')}
          </summary>
          <ActionForm
            action={openIncident}
            errors={errors}
            idField="incidentId"
            infos={infos}
            hidden={request ? { requestId: request } : {}}
            submitLabel={t('incident.save')}
            doneMessage={t('incident.saved')}
            className="space-y-4 border-t border-slate-200/70 p-4"
          >
            {request ? <p className="text-sm text-ink-700">{t('incident.fromRequest')}</p> : null}
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {t('incident.noNames')}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                name="kind"
                label={t('incident.kindLabel')}
                placeholder={t('new.choose')}
                options={kinds}
              />
              <SelectField
                name="severity"
                label={t('incident.severityLabel')}
                placeholder={t('new.choose')}
                options={severities}
              />
            </div>
            <Field
              name="title"
              label={t('incident.name')}
              required
              minLength={3}
              maxLength={120}
              autoComplete="off"
            />
            <Field
              name="noticedAt"
              type="datetime-local"
              label={t('incident.noticedAt')}
              hint={t('incident.localTime')}
              required
            />
            <TextArea label={t('incident.what')} minLength={5} />
          </ActionForm>
        </details>
        {incidents === null ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
            {t('loadFailed')}
          </p>
        ) : incidents.length === 0 ? (
          <EmptyState icon="check" title={t(admin ? 'incident.empty' : 'incident.emptyMine')} />
        ) : (
          incidents.map((i) => (
            <Card key={i.id} as="article">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold break-words text-ink-900">{i.title}</h2>
                <Badge tone={severityTone(i.severity)}>
                  {t(`incident.severity.${i.severity}`)}
                </Badge>
                <Badge tone={i.status === 'resolved' ? 'neutral' : 'brand'}>
                  {t(`incident.status.${i.status}`)}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-ink-600">
                {[
                  t('number', { number: i.number }),
                  t(`incident.kind.${i.kind}`),
                  t('incident.noticed', { time: when(i.noticed_at) }),
                ].join(' · ')}
              </p>
              {i.request_id ? (
                <Link
                  href={`/admin/support/${i.request_id}`}
                  className="inline-flex min-h-12 items-center text-sm font-semibold text-brand-800 underline"
                >
                  {t('incident.request')}
                </Link>
              ) : null}
              <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
                {i.entries.map((e) => (
                  <li key={e.id}>
                    <p className="text-xs font-semibold text-ink-700">
                      {[
                        when(e.created_at),
                        e.author_name ?? t('noName'),
                        t(`incident.kind.${e.kind}`),
                        t(`incident.status.${e.status}`),
                        t(`incident.severity.${e.severity}`),
                      ].join(' · ')}
                    </p>
                    <p className="mt-0.5 break-words whitespace-pre-line text-ink-900">{e.body}</p>
                  </li>
                ))}
              </ol>
              {admin ? (
                <details className="mt-4">
                  <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-brand-800">
                    {t('incident.follow')}
                  </summary>
                  <ActionForm
                    action={addIncidentEntry}
                    errors={errors}
                    hidden={{ incidentId: i.id }}
                    idField="entryId"
                    infos={infos}
                    submitLabel={t('incident.save')}
                    doneMessage={t('incident.saved')}
                    className="mt-2 space-y-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <SelectField
                        name="kind"
                        label={t('incident.kindLabel')}
                        defaultValue={i.kind}
                        options={kinds}
                      />
                      <SelectField
                        name="status"
                        label={t('incident.statusLabel')}
                        defaultValue={i.status}
                        options={nextStatuses(i.status).map((s) => ({
                          value: s,
                          label: t(`incident.status.${s}`),
                        }))}
                      />
                      <SelectField
                        name="severity"
                        label={t('incident.severityLabel')}
                        defaultValue={i.severity}
                        options={severities}
                      />
                    </div>
                    <TextArea
                      label={t('incident.done')}
                      hint={t('incident.noNames')}
                      minLength={5}
                    />
                  </ActionForm>
                </details>
              ) : null}
            </Card>
          ))
        )}
        {list?.more ? <p className="text-sm text-ink-600">{t('incident.more')}</p> : null}
      </div>
    </>
  );
}
