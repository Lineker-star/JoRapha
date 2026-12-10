import type { ReactNode } from 'react';

import { PatientBottomNav } from '@/components/pwa/BottomNav';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';

/** Every page of the patient area goes through the access gate (sign-in, role, MFA for staff). */
export default async function PatientAreaLayout({
  children,
  params,
}: LocaleParams & { children: ReactNode }) {
  const locale = await resolveLocaleParam(params);
  await requireArea('patient', locale);
  // Room for the phone menu at the bottom of small screens.
  return (
    <div className="pb-20 sm:pb-0">
      {children}
      <PatientBottomNav />
    </div>
  );
}
