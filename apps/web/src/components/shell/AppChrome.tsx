'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { LogoMark } from '@/components/ui/Logo';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import type { Role } from '@/lib/access';
import { areaHref } from '@/lib/areas';
import { signOut } from '@/lib/auth/actions';
import {
  activeItem,
  areaOf,
  areasFor,
  fullScreen,
  inApp,
  type NavGroup,
  type NavItem,
  navFor,
  tabsOf,
  VISITOR_NAV,
} from '@/lib/nav';

/** Menu names too long for a button at the bottom of a phone. */
const SHORT = ['findCare', 'signIn', 'community'] as const;
const isShort = (key: string): key is (typeof SHORT)[number] =>
  (SHORT as readonly string[]).includes(key);

/** A short tick under the finger where the phone allows it, as in an installed app. */
const tick = () => {
  if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) navigator.vibrate?.(8);
};

const onNetwork = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};

/** `pinned`: stays above the tabs, so it is seen from anywhere in a long form. */
function OfflineBar({ pinned = false }: { pinned?: boolean }) {
  const t = useTranslations('app');
  const online = useSyncExternalStore(
    onNetwork,
    () => navigator.onLine,
    () => true,
  );
  return (
    <div
      // Not role="status": pages have their own, and a frame must not answer for them.
      aria-live="polite"
      className={`print:hidden ${
        pinned
          ? 'fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 lg:bottom-0 lg:left-[17rem]'
          : ''
      }`}
    >
      {online ? null : (
        <p className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950">
          <Icon name="offline" className="h-4 w-4 shrink-0" />
          {t('offline')}
        </p>
      )}
    </div>
  );
}

/** `unread` null: the notices could not be read, which must not look like "nothing new". */
function Bell({ unread }: { unread: number | null }) {
  const t = useTranslations('app');
  return (
    <Link
      href="/account/inbox"
      aria-label={unread === null ? t('unreadUnknown') : t('unread', { count: unread })}
      className="relative flex h-11 w-11 items-center justify-center rounded-full text-ink-700 transition active:scale-95 active:bg-brand-100 lg:hover:bg-brand-50"
    >
      <Icon name="bell" className="h-6 w-6" />
      {unread !== 0 ? (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-700 px-1 text-[11px] font-bold text-white ring-2 ring-white"
        >
          {unread === null ? '?' : unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </Link>
  );
}

const grouped = (items: NavItem[]) => {
  const groups = new Map<NavGroup, NavItem[]>();
  for (const i of items) groups.set(i.group, [...(groups.get(i.group) ?? []), i]);
  return [...groups];
};

function SignOutForm({ className }: { className: string }) {
  const t = useTranslations('app');
  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={useLocale()} />
      <button type="submit" className={className}>
        <Icon name="logout" className="h-5 w-5 shrink-0" />
        {t('signOut')}
      </button>
    </form>
  );
}

/**
 * The frame of the whole app, for visitors and signed-in people: a side menu on computers; a top bar, tabs and a
 * slide-up menu on phones and tablets.
 */
function AppFrame({
  path,
  signedIn,
  roles,
  unread,
  footer,
  children,
}: {
  path: string;
  signedIn: boolean;
  roles: readonly Role[];
  unread: number | null;
  footer: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const sheet = useRef<HTMLDialogElement>(null);
  const [scrolled, setScrolled] = useState(false);

  const area = areaOf(path, roles);
  const items = signedIn ? navFor(area, roles) : VISITOR_NAV;
  const tabs = tabsOf(items);
  const active = activeItem(path, items);
  const areas = signedIn ? areasFor(roles) : [];
  const homeHref = signedIn ? areaHref(area) : '/';
  const home = path === homeHref;
  const isTab = tabs.some((i) => i.href === path);
  const full = fullScreen(path);
  const title = active
    ? t(`app.nav.${active.key}`)
    : signedIn
      ? t(`areas.${area}.title`)
      : t('common.appName');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 56);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => sheet.current?.close(), [path]);

  const areaLinks =
    areas.length > 1 ? (
      <ul className="space-y-1">
        {areas.map((a) => (
          <li key={a}>
            <Link
              href={areaHref(a)}
              aria-current={a === area ? 'true' : undefined}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium ${
                a === area ? 'bg-white text-brand-900 shadow-sm' : 'text-ink-700 hover:bg-white/70'
              }`}
            >
              {t(`areas.${a}.title`)}
              {a === area ? <Icon name="check" className="h-4 w-4" /> : null}
            </Link>
          </li>
        ))}
      </ul>
    ) : null;

  const menu = (
    <nav aria-label={t('app.menu')}>
      {grouped(items).map(([group, list]) => (
        <div key={group} className="mt-5 first:mt-0">
          <p className="px-3 pb-1 text-xs font-bold text-ink-600">{t(`app.group.${group}`)}</p>
          <ul className="space-y-0.5">
            {list.map((i) => {
              const on = active?.href === i.href;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={on ? 'page' : undefined}
                    className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                      on
                        ? 'bg-brand-200 font-bold text-brand-950'
                        : 'text-ink-700 hover:bg-brand-50 hover:text-brand-800'
                    }`}
                  >
                    <Icon name={i.icon} className="h-5 w-5 shrink-0" />
                    <span className="min-w-0 truncate">{t(`app.nav.${i.key}`)}</span>
                    {i.key === 'notifications' && unread !== null && unread > 0 ? (
                      <span className="ml-auto rounded-full bg-brand-700 px-2 text-xs font-bold text-white">
                        {unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {signedIn ? <p className="mt-5 px-3 text-xs text-ink-600">{t('site.footer.pilot')}</p> : null}
    </nav>
  );

  return (
    <div className="lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-white px-4 py-3 font-semibold text-brand-800 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('app.skip')}
      </a>

      {/* Computer: side menu */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-brand-100 bg-white lg:flex print:hidden">
        <Link href={homeHref} className="flex h-16 shrink-0 items-center gap-2 px-5">
          <LogoMark />
          <span className="text-xl font-extrabold tracking-tight text-brand-950">
            {t('common.appName')}
          </span>
        </Link>
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">{menu}</div>
        <div className="space-y-2 border-t border-brand-100 p-3">
          {areaLinks ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-700 hover:bg-white/70 [&::-webkit-details-marker]:hidden">
                <Icon name="grid" className="h-5 w-5" />
                {t('app.switchArea')}
              </summary>
              {areaLinks}
            </details>
          ) : null}
          {signedIn ? (
            <SignOutForm className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-700 hover:bg-white/70" />
          ) : (
            <Link href="/sign-up" className={buttonClass('primary', 'w-full')}>
              {t('auth.signUp.title')}
            </Link>
          )}
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header
          className={`sticky top-0 z-30 border-b bg-brand-100 pt-[env(safe-area-inset-top)] lg:bg-white/85 lg:backdrop-blur-md transition-[border-color,box-shadow] print:hidden ${
            scrolled ? 'border-b-brand-200 shadow-sm' : 'border-b-transparent'
          }`}
        >
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-2 sm:px-4 lg:h-16">
            <div className="flex min-w-0 flex-1 items-center gap-1 lg:hidden">
              {home ? (
                <Link href={homeHref} className="flex items-center gap-2 px-2 py-1">
                  <LogoMark className="h-8 w-8" />
                  <span className="text-xl font-extrabold tracking-tight text-brand-950">
                    {t('common.appName')}
                  </span>
                </Link>
              ) : (
                <>
                  {isTab ? (
                    <Link
                      href={homeHref}
                      aria-label={t('common.appName')}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95"
                    >
                      <LogoMark className="h-7 w-7" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      aria-label={t('app.back')}
                      onClick={() => {
                        tick();
                        if (window.history.length > 1) router.back();
                        else router.push(homeHref);
                      }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-brand-700 transition active:scale-95 active:bg-brand-100"
                    >
                      <Icon name="chevronLeft" className="h-6 w-6" />
                    </button>
                  )}
                  {/* Appears when the large title of the page has scrolled away. */}
                  <span
                    aria-hidden="true"
                    className={`truncate font-bold transition-opacity duration-200 ${
                      scrolled || full ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {title}
                  </span>
                </>
              )}
            </div>
            <p className="hidden flex-1 truncate text-sm font-semibold text-brand-800 lg:block">
              {signedIn ? t(`areas.${area}.title`) : t('common.tagline')}
            </p>
            <div className="hidden lg:block">
              <LocaleSwitcher />
            </div>
            {signedIn ? <Bell unread={unread} /> : null}
            {signedIn ? (
              <Link
                href="/account"
                aria-label={t('auth.header.account')}
                className="hidden h-11 w-11 items-center justify-center rounded-full bg-white text-brand-800 shadow-sm ring-1 ring-brand-100 hover:bg-brand-100 sm:flex"
              >
                <Icon name="user" className="h-5 w-5" />
              </Link>
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex min-h-10 items-center rounded-full bg-white px-5 text-sm font-bold whitespace-nowrap text-brand-800 shadow-sm ring-1 ring-brand-200 hover:bg-brand-50"
              >
                {t('auth.header.signIn')}
              </Link>
            )}
          </div>
        </header>
        <OfflineBar pinned={!full} />

        <main
          id="content"
          tabIndex={-1}
          className={`flex-1 outline-none ${full ? '' : signedIn ? 'pb-[calc(10rem+env(safe-area-inset-bottom))] lg:pb-12' : 'pb-8'}`}
        >
          {children}
          {full ? null : (
            <p className="mx-auto mt-6 flex max-w-6xl items-start gap-2 px-4 text-sm font-medium text-accent-700 print:hidden">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
              {t('app.emergency')}
            </p>
          )}
        </main>
        {full || signedIn ? null : footer}
      </div>

      {/* Phone and tablet: tabs */}
      {full ? null : (
        <nav
          aria-label={t('nav.label')}
          className="fixed inset-x-0 bottom-0 z-40 rounded-t-3xl border-t border-brand-100 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgb(8_47_73/0.18)] lg:hidden print:hidden"
        >
          <ul className="mx-auto flex max-w-lg px-1 md:max-w-3xl">
            {tabs.map((i) => {
              const on = active?.href === i.href;
              return (
                <li key={i.href} className="min-w-0 flex-1">
                  <Link
                    href={i.href}
                    onClick={tick}
                    aria-current={on ? 'page' : undefined}
                    className={`flex h-[4.25rem] flex-col items-center justify-center gap-1 px-0.5 text-[11px] font-bold transition active:scale-95 ${
                      on ? 'text-brand-700' : 'text-ink-600'
                    }`}
                  >
                    <span
                      className={
                        i.main
                          ? 'flex h-9 w-14 items-center justify-center rounded-2xl bg-gold-400 text-brand-950'
                          : `flex h-8 w-14 items-center justify-center rounded-full transition-colors ${on ? 'bg-brand-200 text-brand-950' : ''}`
                      }
                    >
                      <Icon name={i.icon} className="h-6 w-6" />
                    </span>
                    <span className="max-w-full truncate">
                      {isShort(i.key) ? t(`app.tab.${i.key}`) : t(`app.nav.${i.key}`)}
                    </span>
                  </Link>
                </li>
              );
            })}
            <li className="min-w-0 flex-1">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  tick();
                  sheet.current?.showModal();
                }}
                className="flex h-[4.25rem] w-full flex-col items-center justify-center gap-1 text-[11px] font-bold text-ink-600 transition active:scale-95"
              >
                <span className="flex h-8 w-14 items-center justify-center">
                  <Icon name="grid" className="h-6 w-6" />
                </span>
                {t('app.nav.more')}
              </button>
            </li>
          </ul>
        </nav>
      )}

      {/* Phone: slide-up menu. A native dialog: focus stays inside, Escape and the back gesture close it. */}
      <dialog
        ref={sheet}
        aria-label={t('app.menu')}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="sheet m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl bg-gradient-to-b from-brand-50 to-white p-0 shadow-lift sm:mx-auto sm:max-w-lg lg:hidden"
      >
        <div className="p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden="true" />
          <div className="mb-3 flex items-center justify-between">
            <LocaleSwitcher />
            <button
              type="button"
              aria-label={t('app.close')}
              onClick={() => sheet.current?.close()}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-ink-700 active:scale-95"
            >
              <Icon name="x" className="h-5 w-5" />
            </button>
          </div>
          {menu}
          {areaLinks ? (
            <div className="mt-5">
              <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-brand-800 uppercase">
                {t('app.switchArea')}
              </p>
              {areaLinks}
            </div>
          ) : null}
          {signedIn ? (
            <SignOutForm className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 font-semibold text-ink-900 active:bg-slate-100" />
          ) : (
            <Link href="/sign-up" className={buttonClass('primary', 'mt-5 w-full')}>
              {t('auth.signUp.title')}
            </Link>
          )}
        </div>
      </dialog>
    </div>
  );
}

/** People also read printed pages on a phone, and an installed app has no browser Back button. Never on paper. */
function PrintedPageBar({ home }: { home: string }) {
  const t = useTranslations('app');
  const router = useRouter();
  return (
    <div className="sticky top-0 z-30 border-b border-brand-100 bg-white/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur-md print:hidden">
      <button
        type="button"
        onClick={() => {
          if (window.history.length > 1) router.back();
          else router.push(home);
        }}
        className="inline-flex min-h-12 items-center gap-1 rounded-xl px-2 font-semibold text-brand-700"
      >
        <Icon name="chevronLeft" className="h-6 w-6" />
        {t('back')}
      </button>
    </div>
  );
}

/** The app frame, or a bare page for the ones made to be printed. */
export function AppChrome({
  signedIn,
  roles,
  unread,
  footer,
  children,
}: {
  signedIn: boolean;
  roles: readonly Role[];
  unread: number | null;
  footer: ReactNode;
  children: ReactNode;
}) {
  const path = usePathname();
  const t = useTranslations('app');
  if (inApp(path))
    return (
      <AppFrame path={path} signedIn={signedIn} roles={roles} unread={unread} footer={footer}>
        {children}
      </AppFrame>
    );
  return (
    <div className="flex min-h-dvh flex-col">
      <PrintedPageBar home={signedIn ? areaHref(areaOf(path, roles)) : '/'} />
      <OfflineBar />
      <main className="flex-1">{children}</main>
      <p className="mx-auto flex max-w-6xl items-start gap-2 px-4 py-6 text-sm font-medium text-accent-700 print:hidden">
        <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
        {t('emergency')}
      </p>
    </div>
  );
}
