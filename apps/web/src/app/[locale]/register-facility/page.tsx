import Image from 'next/image';
import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { RegisterFacilityForm } from '@/components/facility/RegisterFacilityForm';
import { ActionForm } from '@/components/ui/ActionForm';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { loadMyApplications } from '@/lib/facility/load';
import type { FacilityApplication } from '@/lib/facility/registration';
import { withdrawApplication } from '@/lib/facility/registrationActions';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const STEPS = ['account', 'send', 'check', 'live'] as const;
const TONE = {
  pending: 'warning',
  approved: 'brand',
  refused: 'danger',
  withdrawn: 'neutral',
} as const;

async function Application({
  a,
  errors,
}: {
  a: FacilityApplication;
  errors: Record<string, string>;
}) {
  const t = await getTranslations('register');
  const td = await getTranslations('directory');
  const format = await getFormatter();
  const day = (at: string) =>
    format.dateTime(new Date(at), { dateStyle: 'medium', timeZone: TIME_ZONE });
  return (
    <Card as="li" className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-semibold text-brand-950">{a.name}</h3>
        <Badge tone={TONE[a.status]}>{t(`status.${a.status}`)}</Badge>
      </div>
      <p className="text-sm text-ink-600">{[td(`types.${a.kind}`), a.town].join(' · ')}</p>
      <p className="text-sm text-ink-700">
        {a.status === 'approved' && a.decided_at
          ? t('mine.approved', { date: day(a.decided_at) })
          : a.status === 'refused' && a.decided_at && a.refusal
            ? t('mine.refused', { date: day(a.decided_at), reason: t(`refusals.${a.refusal}`) })
            : t('mine.sent', { date: day(a.submitted_at) })}
      </p>
      {a.status === 'pending' && a.check_code ? (
        <div className="rounded-2xl bg-brand-100 p-4 text-brand-950">
          <p className="text-sm font-semibold">{t('code.title')}</p>
          <p className="mt-1 font-mono text-3xl font-semibold tracking-[0.2em]">
            {`${a.check_code.slice(0, 3)} ${a.check_code.slice(3)}`}
          </p>
          <p className="mt-2 text-sm">{t(a.codes_left === 0 ? 'code.locked' : 'code.text')}</p>
        </div>
      ) : null}
      {a.status === 'pending' ? (
        <ActionForm
          action={withdrawApplication}
          errors={errors}
          hidden={{ applicationId: a.id }}
          tone="danger"
          submitLabel={t('mine.withdraw')}
          doneMessage={t('mine.withdrawn')}
        />
      ) : null}
    </Card>
  );
}

/**
 * A facility asks to join (0051). Public explanation first; the form needs an account with two-step sign-in, like
 * every staff screen. The database enforces the same.
 */
export default async function RegisterFacilityPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations('register');
  const { signedIn, aal } = await getAuthState();
  const next = encodeURIComponent(`/${locale}/register-facility`);

  if (!signedIn) {
    return (
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-10 sm:py-16 lg:grid-cols-2">
        <div>
          <h1 className="text-3xl font-semibold text-brand-950 sm:text-5xl">{t('title')}</h1>
          <p className="mt-4 text-ink-700 sm:text-lg">{t('intro')}</p>
          <h2 className="mt-8 text-xl font-semibold text-brand-950">{t('steps.title')}</h2>
          <ol className="mt-4 space-y-3">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-200 font-semibold text-brand-950">
                  {i + 1}
                </span>
                <span className="pt-1 text-ink-700">{t(`steps.${s}`)}</span>
              </li>
            ))}
          </ol>
          <div className="mt-8">
            <Link href={`/sign-in?next=${next}`} className={buttonClass('gold')}>
              {t('signIn')}
              <Icon name="arrowRight" />
            </Link>
          </div>
        </div>
        <div className="relative hidden aspect-[4/3] overflow-hidden rounded-[2rem] border-4 border-white shadow-lift lg:block">
          <Image
            src="/images/photos/team-video.webp"
            alt=""
            fill
            sizes="34rem"
            className="object-cover"
          />
        </div>
      </div>
    );
  }
  if (aal !== 'aal2') redirect({ href: `/mfa?next=${next}`, locale });

  const errors = (await getMessages()).register.errors;
  const mine = await loadMyApplications();
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="building" />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 lg:py-8">
        {mine === null ? (
          // Never an empty form because a read failed: the person may already have applied.
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t('mine.unavailable')}
          </p>
        ) : (
          <>
            {mine.length > 0 ? (
              <section aria-labelledby="mine" className="space-y-3">
                <h2 id="mine" className="text-xl font-semibold text-brand-950">
                  {t('mine.title')}
                </h2>
                <ul className="space-y-3">
                  {mine.map((a) => (
                    <Application key={a.id} a={a} errors={errors} />
                  ))}
                </ul>
              </section>
            ) : null}
            <p className="flex gap-2 rounded-2xl bg-brand-100 p-4 text-sm font-medium text-brand-950">
              <Icon name="shield" className="h-5 w-5 shrink-0 text-brand-700" />
              {t('public')}
            </p>
            {mine.length > 0 ? (
              <details>
                <summary className={buttonClass('secondary', 'cursor-pointer list-none')}>
                  {t('another')}
                </summary>
                <div className="mt-5">
                  <RegisterFacilityForm errors={errors} />
                </div>
              </details>
            ) : (
              <RegisterFacilityForm errors={errors} />
            )}
          </>
        )}
      </div>
    </>
  );
}
