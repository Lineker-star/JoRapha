import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/FormParts';
import { LabForm } from '@/components/lab/LabForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { setValidator, upsertTest } from '@/lib/lab/actions';
import { loadCatalogue, loadMyLaboratories, loadTeam } from '@/lib/lab/load';
import { SPECIMEN_TYPES } from '@/lib/lab/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/** The laboratory's tests (with dated prices, RULE-08) and who may release results (facility admin). */
export default async function LabSettingsPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ lab?: string }> }) {
  await resolveLocaleParam(params);
  const t = await getTranslations('lab');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const query = await searchParams;
  const labs = await loadMyLaboratories();
  const lab = labs.ok
    ? (labs.value.find((l) => l.id === query.lab && l.is_admin) ??
      labs.value.find((l) => l.is_admin) ??
      null)
    : null;
  const [catalogue, team] = lab
    ? await Promise.all([loadCatalogue(lab.id), loadTeam(lab.id)])
    : [null, null];
  const input =
    'min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

  return (
    <>
      <PageHeader
        title={t('settings.title')}
        intro={lab ? lab.name : t('settings.intro')}
        icon="settings"
      />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {/* A failed read is said as such, never shown as "not an admin" or an empty list. */}
        {!labs.ok ? (
          <EmptyState icon="alert" title={t('load.tryAgain')} text={t('load.text')} />
        ) : !lab || !catalogue || !team ? (
          <EmptyState icon="lock" title={t('settings.notAdmin')} text={t('load.text')} />
        ) : (
          <>
            <Card>
              <h2 className="text-lg font-bold text-ink-900">{t('settings.tests')}</h2>
              {!catalogue.ok ? (
                <div className="mt-2">
                  <FormMessage tone="error">{t('load.tryAgain')}</FormMessage>
                </div>
              ) : catalogue.value.length ? (
                <ul className="mt-3 divide-y divide-slate-200">
                  {catalogue.value.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span className="font-semibold text-ink-900">
                        {`${c.code} · ${locale === 'fr' ? c.name_fr : c.name_en}`}
                      </span>
                      <span className="flex flex-wrap gap-2">
                        {c.sensitive ? (
                          <Badge tone="warning">{t('settings.sensitive')}</Badge>
                        ) : null}
                        <Badge tone="neutral">
                          {c.price_xaf !== null && c.price_updated_at
                            ? t('settings.priceAsOf', {
                                amount: format.number(c.price_xaf),
                                date: format.dateTime(new Date(c.price_updated_at), {
                                  dateStyle: 'medium',
                                  timeZone: TIME_ZONE,
                                }),
                              })
                            : t('settings.noPrice')}
                        </Badge>
                        {c.status !== 'active' ? (
                          <Badge tone="danger">{t('settings.retired')}</Badge>
                        ) : null}
                        {c.status === 'active' ? (
                          // Retiring hides the test from clinicians ordering: asked first, as other removals are.
                          <details>
                            <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-red-800">
                              {t('settings.retire', { code: c.code })}
                            </summary>
                            <p className="text-sm text-ink-700">{t('settings.retireWarning')}</p>
                            <LabForm
                              action={upsertTest}
                              tone="danger"
                              hidden={{
                                labId: lab.id,
                                code: c.code,
                                specimen: c.specimen_type,
                                active: 'false',
                              }}
                              submitLabel={t('settings.retireConfirm', { code: c.code })}
                            />
                          </details>
                        ) : (
                          <LabForm
                            action={upsertTest}
                            tone="secondary"
                            hidden={{
                              labId: lab.id,
                              code: c.code,
                              specimen: c.specimen_type,
                              active: 'true',
                            }}
                            submitLabel={t('settings.restore', { code: c.code })}
                          />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-ink-600">{t('settings.noTests')}</p>
              )}
              <details className="mt-4">
                <summary className="min-h-12 cursor-pointer font-semibold text-brand-700">
                  {t('settings.add')}
                </summary>
                <LabForm
                  action={upsertTest}
                  hidden={{ labId: lab.id }}
                  submitLabel={t('settings.save')}
                  doneMessage={t('settings.saved')}
                  className="mt-3 grid gap-3 sm:grid-cols-2"
                >
                  {(['code', 'nameFr', 'nameEn', 'price'] as const).map((f) => (
                    <label key={f} className="text-sm font-semibold text-ink-900">
                      {t(`settings.${f}`)}
                      <input
                        name={f}
                        required={f !== 'price'}
                        inputMode={f === 'price' ? 'numeric' : undefined}
                        pattern={f === 'price' ? '[0-9]*' : undefined}
                        aria-describedby={f === 'price' ? 'lab-price-help' : undefined}
                        className={input}
                      />
                      {f === 'price' ? (
                        <span id="lab-price-help" className="mt-1 block font-normal text-ink-600">
                          {t('settings.priceHelp')}
                        </span>
                      ) : null}
                    </label>
                  ))}
                  <label className="text-sm font-semibold text-ink-900">
                    {t('settings.specimen')}
                    <select name="specimen" className={input} defaultValue="blood">
                      {SPECIMEN_TYPES.map((s) => (
                        <option key={s} value={s}>
                          {t(`specimen.${s}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-h-12 items-center gap-2 text-sm font-semibold text-ink-900">
                    <input type="checkbox" name="sensitive" className="h-5 w-5" />
                    {t('settings.sensitiveHelp')}
                  </label>
                </LabForm>
              </details>
            </Card>
            <Card>
              <h2 className="text-lg font-bold text-ink-900">{t('settings.validators')}</h2>
              <p className="mt-1 text-sm text-ink-600">{t('settings.validatorsHelp')}</p>
              {!team.ok ? (
                <div className="mt-2">
                  <FormMessage tone="error">{t('load.tryAgain')}</FormMessage>
                </div>
              ) : team.value.length ? (
                <ul className="mt-3 space-y-2">
                  {team.value.map((m) => (
                    <li
                      key={m.user_id}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-ink-900">
                        {m.name ?? t('settings.unnamed')}
                      </span>
                      <LabForm
                        action={setValidator}
                        tone={m.validator ? 'secondary' : 'primary'}
                        hidden={{
                          labId: lab.id,
                          userId: m.user_id,
                          active: m.validator ? 'false' : 'true',
                        }}
                        submitLabel={t(
                          m.validator ? 'settings.removeValidator' : 'settings.makeValidator',
                          { name: m.name ?? '' },
                        )}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-ink-600">{t('settings.noStaff')}</p>
              )}
            </Card>
          </>
        )}
      </div>
    </>
  );
}
