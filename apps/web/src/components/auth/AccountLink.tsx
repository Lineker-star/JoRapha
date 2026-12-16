import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { getAuthState } from '@/lib/auth/session';

/** Header link: "Sign in" when signed out, "My account" when signed in. */
export async function AccountLink() {
  const t = await getTranslations('auth.header');
  let signedIn = false;
  try {
    signedIn = (await getAuthState()).signedIn;
  } catch {
    // Supabase not configured (e.g. a build without NEXT_PUBLIC_SUPABASE_*): show the signed-out header.
  }
  return (
    <Link
      href={signedIn ? '/account' : '/sign-in'}
      className="inline-flex min-h-10 items-center rounded-lg bg-brand-400 px-4 text-sm font-semibold whitespace-nowrap text-brand-950 shadow-sm hover:bg-brand-300"
    >
      {signedIn ? t('account') : t('signIn')}
    </Link>
  );
}
