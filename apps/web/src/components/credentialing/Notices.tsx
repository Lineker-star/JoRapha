import type { Messages } from '@jorapha/i18n';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { markNoticeRead } from '@/lib/credentialing/actions';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface NoticeRow {
  id: string;
  template_code: keyof Messages['credentialing']['notices']['templates'];
  about_date: string;
  read_at: string | null;
}

/** My unread notices (ids and a template code only; the text comes from the translations). */
export async function Notices() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('my_notifications', { p_limit: 200 });
  if (error) {
    // A failed read must not look like "nothing to see".
    const te = await getTranslations('credentialing.notices');
    return (
      <p role="alert" className="mx-auto max-w-5xl px-4 pt-8 text-red-900">
        {te('unavailable')}
      </p>
    );
  }
  const notices = ((data ?? []) as NoticeRow[]).filter((n) => !n.read_at).slice(0, 20);
  if (notices.length === 0) return null;
  const t = await getTranslations('credentialing.notices');
  const format = await getFormatter();
  const locale = await getLocale();

  return (
    <section className="mx-auto max-w-5xl px-4 pt-8">
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <ul className="mt-3 divide-y divide-amber-200 rounded-2xl border border-amber-300 bg-amber-50">
        {notices.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p>
              {t(`templates.${n.template_code}`, {
                date: format.dateTime(new Date(`${n.about_date}T00:00:00Z`), {
                  dateStyle: 'medium',
                  timeZone: 'UTC',
                }),
              })}
            </p>
            <form action={markNoticeRead}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="noticeId" value={n.id} />
              <button type="submit" className="min-h-12 px-3 font-medium text-brand-700 underline">
                {t('markRead')}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
