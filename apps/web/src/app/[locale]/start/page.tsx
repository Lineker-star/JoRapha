import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { areaHref } from '@/lib/areas';
import { getAuthState } from '@/lib/auth/session';
import { areaOf } from '@/lib/nav';

/** Where the installed app opens: the home of my own area, or the sign-in page. Each area checks access again. */
export default async function StartPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { signedIn, roles } = await getAuthState();
  redirect({
    href: signedIn ? areaHref(areaOf('/start', roles)) : '/sign-in',
    locale,
  });
}
