import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useAppSession } from '../../src/lib/AppSession';
import { supabase } from '../../src/lib/supabase';

/**
 * jorapha-patient://auth/callback?code=… — the e-mail sign-in link opens the app here. The PKCE code is exchanged
 * for a session on this phone (the link must be opened on the phone that asked for it).
 */
export default function AuthCallback() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { reportLinkFailure, waitForSignOut } = useAppSession();

  useEffect(() => {
    void (async () => {
      let ok = false;
      try {
        await waitForSignOut();
        ok = typeof code === 'string' && !(await supabase.auth.exchangeCodeForSession(code)).error;
      } catch {
        // For example, the phone's secure storage failed: the same message, never an endless spinner.
      }
      if (!ok) reportLinkFailure();
      // Back to the home screen that is already open: replace() would put a second one on top of it.
      router.dismissTo('/');
    })();
  }, [code, reportLinkFailure, waitForSignOut]);

  return (
    <View className="flex-1 items-center justify-center bg-white">
      <ActivityIndicator />
    </View>
  );
}
