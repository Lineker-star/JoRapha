import { getLocale, getTranslations } from 'next-intl/server';

import { CommunityForm } from '@/components/community/CommunityForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { approveContent } from '@/lib/community/actions';
import { loadVisitContent } from '@/lib/community/load';

/**
 * Visit forms and activity types: a platform admin RECORDS clinical governance's decision (with its reference).
 * The admin does not decide; the reference must point to the governance record.
 */
export default async function VisitContentPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('community');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const loaded = await loadVisitContent();

  const approveForm = (kind: 'form' | 'activity', key: string) => (
    <CommunityForm
      action={approveContent}
      hidden={{ kind, key }}
      submitLabel={t('content.approve')}
      doneMessage={t('content.approved')}
      className="mt-3 space-y-2"
    >
      <label className="block text-sm font-semibold text-ink-900" htmlFor={`ref-${kind}-${key}`}>
        {t('content.reference')}
      </label>
      <input
        id={`ref-${kind}-${key}`}
        name="reference"
        maxLength={300}
        className="min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700"
      />
    </CommunityForm>
  );

  return (
    <>
      <PageHeader title={t('content.title')} intro={t('content.intro')} icon="clipboard" />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {!loaded.ok ? (
          <EmptyState icon="lock" title={t(`load.${loaded.reason}`)} text={t('load.text')} />
        ) : (
          <>
            <section className="space-y-3">
              <h2 className="text-xl font-bold text-ink-900">{t('content.forms')}</h2>
              {loaded.value.forms.map((f) => (
                <Card key={f.id} as="div">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink-900">
                      {locale === 'fr' ? f.title_fr : f.title_en}
                      {` · ${f.code} v${String(f.version)}`}
                    </p>
                    <Badge tone={f.status === 'approved' ? 'brand' : 'warning'}>
                      {t(
                        `content.status.${f.status === 'approved' ? 'approved' : f.status === 'retired' ? 'retired' : 'draft'}`,
                      )}
                    </Badge>
                  </div>
                  {/* The questions and their danger rules, to compare with the governance record before recording. */}
                  <details className="mt-2 text-sm">
                    <summary className="min-h-12 cursor-pointer font-semibold text-brand-700">
                      {t('content.fieldCount', { count: f.fields.length })}
                    </summary>
                    <ul className="mt-2 space-y-1 text-ink-800">
                      {(
                        f.fields as {
                          key: string;
                          type: string;
                          label_fr: string;
                          label_en: string;
                          danger?: Record<string, unknown>;
                        }[]
                      ).map((q) => (
                        <li key={q.key}>
                          {locale === 'fr' ? q.label_fr : q.label_en}
                          {` (${q.type})`}
                          {q.danger
                            ? ` — ${t('content.dangerRule', { rule: JSON.stringify(q.danger) })}`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {f.status === 'draft' ? approveForm('form', f.id) : null}
                </Card>
              ))}
            </section>
            <section className="space-y-3">
              <h2 className="text-xl font-bold text-ink-900">{t('content.activities')}</h2>
              {loaded.value.activities.map((a) => (
                <Card key={a.code} as="div">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink-900">
                      {locale === 'fr' ? a.label_fr : a.label_en}
                      {` · ${a.form_code}`}
                    </p>
                    <Badge tone={a.status === 'approved' ? 'brand' : 'warning'}>
                      {t(
                        `content.status.${a.status === 'approved' ? 'approved' : a.status === 'retired' ? 'retired' : 'draft'}`,
                      )}
                    </Badge>
                  </div>
                  {a.status === 'draft' ? approveForm('activity', a.code) : null}
                </Card>
              ))}
            </section>
          </>
        )}
      </div>
    </>
  );
}
