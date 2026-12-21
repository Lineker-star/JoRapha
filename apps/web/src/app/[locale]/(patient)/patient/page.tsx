import { getFormatter, getTranslations } from 'next-intl/server';

import { Notices } from '@/components/credentialing/Notices';
import { InstallButton } from '@/components/pwa/Pwa';
import { RegisterForm } from '@/components/registration/PatientForms';
import { CHANNEL_ICON } from '@/components/scheduling/channelIcon';
import { RefreshOnReturn } from '@/components/shell/RefreshOnReturn';
import { buttonClass } from '@/components/ui/Button';
import { Badge, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { LogoMark } from '@/components/ui/Logo';
import { BannerPhoto } from '@/components/ui/Photo';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { statusSchema } from '@/lib/assistant/rules';
import { getAuthState } from '@/lib/auth/session';
import { loadCareLinks, loadMe } from '@/lib/registration/load';
import { myPatientChoices } from '@/lib/scheduling/load';
import {
  type AppointmentStatus,
  type Channel,
  holdExpired,
  statusTone,
  TIME_ZONE,
} from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Visit {
  appointment_id: string;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  status: AppointmentStatus;
  hold_expires_at: string;
  practitioner_name: string | null;
  organization_name: string;
}

const QUICK: {
  href: string;
  key: 'book' | 'find' | 'results' | 'medicines' | 'messages' | 'family' | 'learn' | 'profile';
  icon: IconName;
  tone: string;
}[] = [
  { href: '/patient/book', key: 'book', icon: 'calendar', tone: 'bg-brand-100 text-brand-800' },
  { href: '/directory', key: 'find', icon: 'mapPin', tone: 'bg-gold-100 text-gold-700' },
  {
    href: '/patient/health#results',
    key: 'results',
    icon: 'flask',
    tone: 'bg-brand-200 text-brand-900',
  },
  {
    href: '/patient/health#medicines',
    key: 'medicines',
    icon: 'pill',
    tone: 'bg-brand-100 text-brand-800',
  },
  {
    href: '/patient/appointments',
    key: 'messages',
    icon: 'message',
    tone: 'bg-brand-100 text-brand-800',
  },
  { href: '/patient/family', key: 'family', icon: 'users', tone: 'bg-gold-100 text-gold-700' },
  { href: '/patient/content', key: 'learn', icon: 'book', tone: 'bg-brand-200 text-brand-900' },
  { href: '/patient/profile', key: 'profile', icon: 'user', tone: 'bg-brand-200 text-brand-900' },
];

/** Patient home: the next appointment first, then one tap to everything else. Before registration: the form. */
export default async function PatientHomePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const h = await getTranslations('home2');
  const t = await getTranslations('registration');
  const ts = await getTranslations('scheduling');
  const ta = await getTranslations('assistant');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const { me, version, open, synthetic } = await loadMe();
  const testNotice = synthetic ? (
    <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{t('synthetic')}</p>
  ) : null;

  if (!me) {
    return (
      <>
        <PageHeader title={t('register.title')} intro={t('register.intro')} icon="user" />
        <div className="mx-auto max-w-2xl space-y-5 px-4 py-5">
          {testNotice}
          <p className="text-ink-600">{t('register.notProof')}</p>
          {open && version ? (
            <RegisterForm noticeVersion={version} />
          ) : (
            <p className="rounded-xl bg-brand-50 px-4 py-3 text-brand-900">{t('closed')}</p>
          )}
        </div>
      </>
    );
  }

  const supabase = await createSupabaseServerClient();
  const choices = await myPatientChoices((await getAuthState()).userId ?? '');
  const [visits, links, assistantStatus] = await Promise.all([
    // Mine and those of the people I help: an empty card must not hide a child's appointment.
    Promise.all(
      choices.map((c) =>
        supabase
          .schema('api')
          .rpc('my_appointments', c.isSelf ? {} : { p_patient_id: c.patientId }),
      ),
    ),
    loadCareLinks(),
    supabase.schema('api').rpc('assistant_status'),
  ]);
  if (visits.some((v) => v.error)) throw new Error('could not read the appointments');
  // Off by default; the link appears only when the assistant may answer.
  const assistant = statusSchema.safeParse(assistantStatus.data);
  const now = new Date().getTime();
  const next = visits
    .flatMap((v, i) =>
      (v.data as Visit[]).map((row) => ({
        ...row,
        who: choices[i]?.isSelf ? null : (choices[i]?.name ?? tc('health.someone')),
      })),
    )
    .filter(
      (v) =>
        ['requested', 'confirmed', 'checked_in', 'in_progress'].includes(v.status) &&
        !holdExpired(v.status, v.hold_expires_at) &&
        new Date(v.ends_at).getTime() > now,
    )
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const pending = next?.status === 'requested';
  const requests = links.about_me.filter((l) => l.type === 'request').length;
  const people = links.as_caregiver.filter((l) => l.effective && l.patient_id);

  return (
    <div className="mx-auto max-w-6xl space-y-7 px-4 pb-6 lg:pt-6">
      <RefreshOnReturn />
      {/* One surface with the top bar on a phone; a banner on a computer. */}
      <header className="relative isolate -mx-4 overflow-hidden rounded-b-[2rem] bg-gradient-to-b from-brand-100 to-brand-200 px-5 pt-2 pb-6 sm:px-8 lg:mx-0 lg:min-h-[16rem] lg:rounded-[2rem] lg:bg-gradient-to-br lg:from-brand-200 lg:to-brand-100 lg:p-9">
        <span aria-hidden="true" className="hero-glow absolute inset-0 -z-20" />
        <span aria-hidden="true" className="hero-grid absolute inset-0 -z-20 hidden lg:block" />
        {/* Computers only; on a phone the banner stays short so the next appointment shows first. */}
        <BannerPhoto
          name="consultClinic"
          icon="heart"
          priority
          className="absolute top-1/2 right-16 -z-10 hidden -translate-y-1/2 lg:block"
        />
        <span
          aria-hidden="true"
          className="absolute -top-20 -right-14 -z-10 h-56 w-56 rounded-full bg-white/40 lg:hidden"
        />
        <h1 className="text-[1.9rem] leading-tight font-extrabold text-brand-950 lg:max-w-[60%] lg:text-[2.6rem]">
          {h('helloName', { name: me.person.given_names })}
        </h1>
        <p className="mt-1 text-ink-700">{h('subtitle')}</p>
        <p className="mt-1 text-xs text-ink-700">
          {ts('appointments.updated', {
            time: format.dateTime(new Date(now), {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: TIME_ZONE,
            }),
          })}
        </p>
        <Link
          href="/patient/book"
          className="mt-5 flex min-h-16 max-w-xl items-center gap-3 rounded-2xl bg-white px-4 shadow-card transition hover:shadow-lift active:scale-[0.99] lg:max-w-[55%]"
        >
          <Icon name="search" className="h-6 w-6 shrink-0 text-brand-700" />
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-brand-950">{h('searchTitle')}</span>
            <span className="block truncate text-sm text-ink-600">{h('searchText')}</span>
          </span>
          <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-ink-600" />
        </Link>
      </header>
      {testNotice}
      {requests > 0 ? (
        <Link
          href="/patient/family"
          className="flex min-h-16 items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 font-semibold text-amber-950 active:scale-[0.99]"
        >
          <Icon name="users" className="h-6 w-6 shrink-0" />
          <span className="min-w-0 flex-1">{h('accessRequests', { count: requests })}</span>
          <Icon name="chevronRight" className="h-5 w-5 shrink-0" />
        </Link>
      ) : null}
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="next" className="min-w-0">
          <SectionTitle
            id="next"
            title={h('next')}
            href="/patient/appointments"
            more={h('seeAll')}
          />
          {next ? (
            <Link
              href="/patient/appointments"
              className={`mt-3 flex items-center gap-4 rounded-3xl p-5 shadow-card transition active:scale-[0.99] ${
                // A request is not an appointment yet: it must not look like one.
                pending
                  ? 'border-2 border-dashed border-amber-400 bg-white text-ink-900'
                  : 'bg-gradient-to-br from-brand-300 to-brand-400 text-brand-950'
              }`}
            >
              <span
                className={`flex w-16 shrink-0 flex-col items-center rounded-2xl py-2 ring-1 ${
                  pending ? 'bg-amber-50 ring-amber-200' : 'bg-white text-brand-950 ring-white'
                }`}
              >
                <span className="text-2xl leading-none font-extrabold">
                  {format.dateTime(new Date(next.starts_at), {
                    day: 'numeric',
                    timeZone: TIME_ZONE,
                  })}
                </span>
                <span className="mt-1 text-xs uppercase">
                  {format.dateTime(new Date(next.starts_at), {
                    month: 'short',
                    timeZone: TIME_ZONE,
                  })}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lg leading-snug font-extrabold break-words">
                  {next.practitioner_name ?? ts('book.clinician')}
                </span>
                <span
                  className={`block truncate text-sm ${pending ? 'text-ink-600' : 'text-brand-950'}`}
                >
                  {next.organization_name}
                </span>
                <span className="mt-1 block truncate text-sm font-semibold">
                  {next.who ? h('forWho', { name: next.who }) : h('forMe')}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name="clock" className="h-4 w-4" />
                    {format.dateTime(new Date(next.starts_at), {
                      weekday: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: TIME_ZONE,
                    })}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={CHANNEL_ICON[next.channel]} className="h-4 w-4" />
                    {ts(`channel.${next.channel}`)}
                  </span>
                  <Badge tone={statusTone(next.status)}>{ts(`status.${next.status}`)}</Badge>
                </span>
                {pending ? (
                  <span className="mt-1 block text-sm text-ink-600">
                    {ts('appointments.waiting', {
                      time: format.dateTime(new Date(next.hold_expires_at), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: TIME_ZONE,
                      }),
                    })}
                  </span>
                ) : null}
              </span>
              <Icon name="chevronRight" className="h-5 w-5 shrink-0" />
            </Link>
          ) : (
            <div className="mt-3">
              <EmptyState
                icon="calendar"
                title={h('noNext')}
                text={h('noNextText')}
                action={
                  <Link href="/patient/book" className={buttonClass('primary')}>
                    {h('book')}
                  </Link>
                }
              />
            </div>
          )}
        </section>

        {/* The number to show at the desk */}
        <section aria-labelledby="card" className="min-w-0">
          <SectionTitle id="card" title={h('card')} />
          <div className="relative mt-3 overflow-hidden rounded-3xl bg-gradient-to-br from-white to-brand-100 p-5 ring-1 ring-brand-200 text-brand-950 shadow-card">
            <span
              aria-hidden="true"
              className="absolute -top-16 -right-12 h-44 w-44 rounded-full bg-gold-100"
            />
            <div className="flex items-center justify-between">
              <LogoMark className="h-9 w-9" />
              <Icon name="shield" className="h-5 w-5 text-brand-700" />
            </div>
            <p className="mt-5 truncate text-lg font-extrabold">
              {`${me.person.given_names} ${me.person.family_name}`}
            </p>
            <p
              className="mt-1 font-mono text-lg tracking-wide"
              data-testid="jorapha-id"
              data-patient-id={me.id}
            >
              {me.jorapha_id ?? ''}
            </p>
            <p className="mt-2 text-xs text-brand-900">{h('cardHint')}</p>
          </div>
        </section>
      </div>

      <section aria-labelledby="quick">
        <SectionTitle id="quick" title={h('quick')} />
        <ul className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 rounded-3xl bg-white p-4 shadow-card ring-1 ring-brand-100/70 lg:grid-cols-8">
          {QUICK.map((q) => (
            <li key={q.key} className="min-w-0">
              <Link
                href={q.href}
                className="group flex flex-col items-center gap-2 rounded-2xl py-1 text-center transition active:scale-95 lg:hover:bg-slate-50"
              >
                <span
                  className={`flex h-14 w-14 items-center justify-center rounded-2xl transition group-hover:-translate-y-0.5 group-hover:shadow-card ${q.tone}`}
                >
                  <Icon name={q.icon} className="h-6 w-6" />
                </span>
                <span className="max-w-full text-xs leading-tight font-semibold text-ink-700">
                  {h(q.key)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Notices compact />

      {people.length > 0 ? (
        <section aria-labelledby="people">
          <SectionTitle id="people" title={h('people')} href="/patient/family" more={h('seeAll')} />
          <ul className="no-scrollbar -mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-2">
            {people.map((p) => (
              <li key={p.id} className="shrink-0 snap-start">
                <Link
                  // A helper who may only book sees the visits, never the record (0055).
                  href={
                    p.can_view_record ? `/patient/records/${p.patient_id}` : '/patient/appointments'
                  }
                  className="flex w-44 items-center gap-3 rounded-2xl bg-white p-3 shadow-card ring-1 ring-brand-100/70 active:scale-[0.98]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700">
                    <Icon name="user" />
                  </span>
                  <span className="min-w-0 truncate text-sm font-semibold">
                    {p.name ?? tc('health.someone')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/patient/content"
          className="flex items-center gap-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70 transition active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-300 text-brand-950">
            <Icon name="book" className="h-6 w-6" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-ink-900">{h('learnTitle')}</span>
            <span className="mt-0.5 block text-sm text-ink-700">{h('learnText')}</span>
          </span>
        </Link>
        {assistant.success && assistant.data.available ? (
          <Link
            href="/patient/assistant"
            className="flex items-center gap-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-300 text-brand-950">
              <Icon name="message" className="h-6 w-6" />
            </span>
            <span className="font-semibold text-brand-900">{ta('title')}</span>
          </Link>
        ) : null}
        <InstallButton />
      </div>
    </div>
  );
}
