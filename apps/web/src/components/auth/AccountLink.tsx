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
      className="rounded-lg px-2 py-2 text-sm font-semibold whitespace-nowrap text-brand-700 hover:bg-brand-50 sm:px-3"
    >
      {signedIn ? t('account') : t('signIn')}
    </Link>
  );
}
