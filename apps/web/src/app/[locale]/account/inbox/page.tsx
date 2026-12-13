import { getLocale, getTranslations } from 'next-intl/server';

import { NoticeRow } from '@/components/credentialing/Notices';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { markAllNoticesRead } from '@/lib/credentialing/actions';
import { needsAction } from '@/lib/notices';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** All my notices, read and unread, newest first. */
export default async function InboxPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  if (!(await getAuthState()).signedIn)
    redirect({ href: '/sign-in?next=' + encodeURIComponent(`/${locale}/account/inbox`), locale });
  const t = await getTranslations('inbox');
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('my_notifications', { p_limit: 100 });
  if (error) throw new Error('could not read the notices');
  const rows = data as {
    id: string;
    template_code: string;
    about_date: string;
    read_at: string | null;
  }[];
  // What still asks for an answer is marked one by one.
  const unread = rows.filter((n) => !n.read_at && !needsAction(n.template_code));
  const waiting = rows.filter((n) => !n.read_at && needsAction(n.template_code)).length;

  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        icon="bell"
        actions={
          unread.length > 0 ? (
            <form action={markAllNoticesRead}>
              <input type="hidden" name="locale" value={await getLocale()} />
              {unread.map((n) => (
                <input key={n.id} type="hidden" name="noticeId" value={n.id} />
              ))}
              <button type="submit" className={buttonClass('secondary')}>
                <Icon name="check" />
                {t('markAll')}
              </button>
            </form>
          ) : null
        }
      />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        {waiting > 0 ? (
          <p className="rounded-2xl bg-amber-50 p-4 text-sm font-medium text-amber-950">
            {t('waiting', { count: waiting })}
          </p>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState icon="bell" title={t('empty')} text={t('emptyText')} />
        ) : (
          <ul className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
            {rows.map((n) => (
              <NoticeRow
                key={n.id}
                notice={{
                  id: n.id,
                  code: n.template_code,
                  aboutDate: n.about_date,
                  read: n.read_at !== null,
                }}
              />
            ))}
          </ul>
        )}
        <Link href="/account/notifications" className={buttonClass('ghost')}>
          <Icon name="settings" />
          {t('settings')}
        </Link>
      </div>
    </>
  );
}
