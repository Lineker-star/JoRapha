'use client';

import { useTranslations } from 'next-intl';

import { Link, usePathname } from '@/i18n/navigation';

const ITEMS = [
  {
    href: '/patient',
    key: 'record',
    icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0',
  },
  {
    href: '/directory',
    key: 'directory',
    icon: 'M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  },
  {
    href: '/account',
    key: 'account',
    icon: 'M10.3 4.3a1.7 1.7 0 0 1 3.4 0l.2 1a7 7 0 0 1 1.8 1l1-.3a1.7 1.7 0 0 1 2 2.9l-.8.7a7 7 0 0 1 0 2.1l.8.7a1.7 1.7 0 0 1-2 2.9l-1-.3a7 7 0 0 1-1.8 1l-.2 1a1.7 1.7 0 0 1-3.4 0l-.2-1a7 7 0 0 1-1.8-1l-1 .3a1.7 1.7 0 0 1-2-2.9l.8-.7a7 7 0 0 1 0-2.1l-.8-.7a1.7 1.7 0 0 1 2-2.9l1 .3a7 7 0 0 1 1.8-1ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  },
] as const;

/** Phone-style navigation for the patient area: fixed at the bottom on small screens, hidden on wider ones. */
export function PatientBottomNav() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  return (
    <nav
      aria-label={t('label')}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      <ul className="grid grid-cols-3">
        {ITEMS.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                  active ? 'text-brand-700' : 'text-ink-600'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={item.icon} />
                </svg>
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
