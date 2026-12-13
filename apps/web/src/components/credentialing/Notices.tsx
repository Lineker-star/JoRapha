import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { getAuthState } from '@/lib/auth/session';
import { markNoticeRead } from '@/lib/credentialing/actions';
import { areaOf } from '@/lib/nav';
import { byNeed, type NoticeCode, noticeIcon, noticeLinks } from '@/lib/notices';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface Notice {
  id: string;
  code: string;
  aboutDate: string;
  practitionerId?: string | null;
  read: boolean;
}

/** One notice (ids and a code only; the text comes from the translations), with where it leads and "mark as read". */
export async function NoticeRow({
  notice,
  className = 'flex',
}: {
  notice: Notice;
  className?: string;
}) {
  const t = await getTranslations('credentialing.notices');
  const ti = await getTranslations('inbox');
  const ta = await getTranslations('areas');
  const format = await getFormatter();
  const locale = await getLocale();
  const { roles } = await getAuthState();
  const key = `templates.${notice.code}` as `templates.${NoticeCode}`;
  const links = notice.practitionerId
    ? [`/admin/verification?id=${notice.practitionerId}`]
    : noticeLinks(notice.code, roles);
  return (
    <li className={`${className} gap-3 p-4 ${notice.read ? '' : 'bg-brand-50/60'}`}>
      <span
        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
          notice.read ? 'bg-slate-100 text-ink-600' : 'bg-brand-100 text-brand-800'
        }`}
      >
        <Icon name={noticeIcon(notice.code)} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-[15px] ${notice.read ? 'text-ink-700' : 'font-medium'}`}>
          {notice.read ? null : <span className="sr-only">{`${ti('new')} · `}</span>}
          {t(t.has(key) ? key : 'templates.other', {
            date: format.dateTime(new Date(`${notice.aboutDate}T00:00:00Z`), {
              dateStyle: 'medium',
              timeZone: 'UTC',
            }),
          })}
        </p>
        <div className="-mb-2 flex flex-wrap items-center gap-x-5">
          {links.map((href) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700"
            >
              {links.length > 1
                ? ti('openIn', { place: ta(`${areaOf(href, roles)}.title`) })
                : ti('open')}
            </Link>
          ))}
          {notice.read ? null : (
            <form action={markNoticeRead}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="noticeId" value={notice.id} />
              <button type="submit" className="min-h-11 text-sm font-medium text-ink-600">
                {t('markRead')}
              </button>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}

/** My unread notices on the home pages, those that ask for something first. All of them are in the inbox. */
export async function Notices({ compact = false }: { compact?: boolean }) {
  const shown = 3;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_unread_notifications', { p_limit: 20 });
  const t = await getTranslations('credentialing.notices');
  const frame = compact ? '' : 'mx-auto max-w-6xl px-4 pt-5';
  if (error) {
    // A failed read must not look like "nothing to see".
    return (
      <p role="alert" className={`${frame} text-red-900`}>
        {t('unavailable')}
      </p>
    );
  }
  const all = data as {
    id: string;
    template_code: string;
    about_date: string;
    practitioner_id: string | null;
    unread_total: number;
  }[];
  if (!all[0]) return null;
  const total = all[0].unread_total;
  const rows = byNeed(all.map((n) => ({ ...n, code: n.template_code }))).slice(0, shown);
  const ti = await getTranslations('inbox');
  return (
    <section className={frame} aria-labelledby="notices">
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <h2 id="notices" className="border-b border-slate-200/70 px-4 py-3 text-sm font-semibold">
          {t('title')}
        </h2>
        <ul className="divide-y divide-slate-200/70">
          {rows.map((n, i) => (
            <NoticeRow
              key={n.id}
              // A phone shows one only, so that the home page stays in view.
              className={i === 0 ? 'flex' : 'hidden lg:flex'}
              notice={{
                id: n.id,
                code: n.template_code,
                aboutDate: n.about_date,
                practitionerId: n.practitioner_id,
                read: false,
              }}
            />
          ))}
        </ul>
        {total > 1 ? (
          <Link
            href="/account/inbox"
            className={`min-h-12 items-center justify-center ${
              total > rows.length ? 'flex' : 'flex lg:hidden'
            } border-t border-slate-200/70 text-sm font-semibold text-brand-700`}
          >
            {ti('more', { count: total })}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
