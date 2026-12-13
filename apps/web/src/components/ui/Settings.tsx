import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';

import { Icon, type IconName } from './Icon';

/** A settings list as in a phone's own settings: one row per subject, the whole row is the button. */
export function SettingsGroup({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
      {children}
    </ul>
  );
}

export function SettingsIcon({ name }: { name: IconName }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
      <Icon name={name} />
    </span>
  );
}

export function SettingsLink({
  href,
  icon,
  title,
  text,
}: {
  href: string;
  icon: IconName;
  title: string;
  text?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-16 items-center gap-3 px-4 py-2.5 active:bg-slate-50 lg:hover:bg-slate-50"
      >
        <SettingsIcon name={icon} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          {text ? <span className="block text-sm text-ink-600">{text}</span> : null}
        </span>
        <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-ink-400" />
      </Link>
    </li>
  );
}
