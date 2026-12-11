'use client';

import { useTranslations } from 'next-intl';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Link, usePathname } from '@/i18n/navigation';

const ITEMS: {
  href: string;
  key: 'record' | 'appointments' | 'directory' | 'account';
  icon: IconName;
}[] = [
  { href: '/patient', key: 'record', icon: 'user' },
  { href: '/patient/appointments', key: 'appointments', icon: 'calendar' },
  { href: '/directory', key: 'directory', icon: 'mapPin' },
  { href: '/account', key: 'account', icon: 'settings' },
];

/** Phone-style navigation for the patient area: fixed at the bottom on small screens, hidden on wider ones. */
export function PatientBottomNav() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  return (
    <nav
      data-bottom-nav
      aria-label={t('label')}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(15_23_42/0.06)] backdrop-blur sm:hidden"
    >
      <ul className="grid grid-cols-4">
        {ITEMS.map((item) => {
          // My record is active only on its own page, so Appointments can light up under /patient/.
          const active =
            item.href === '/patient'
              ? pathname === '/patient' || pathname.startsWith('/patient/records')
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                  active ? 'text-brand-700' : 'text-ink-600'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full ${
                    active ? 'bg-brand-100' : ''
                  }`}
                >
                  <Icon name={item.icon} className="h-5 w-5" />
                </span>
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
